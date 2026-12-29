import { API_BASE_URL } from "@/config/Index";
import { supabase } from "@/lib/supabaseClient";

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data: T;
  timestamp?: string;
}

export class ApiError extends Error {
  statusCode: number;
  details?: any;

  constructor(message: string, statusCode: number, details?: any) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

// -------------------------------------------------------------
// Core HTTP Request Engine (Routes to Express /api/v1/...)
// -------------------------------------------------------------
async function getAuthHeaders(): Promise<HeadersInit> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers["Authorization"] = `Bearer ${session.access_token}`;
    }
  } catch (err) {
    console.warn("[apiClient] Could not read Supabase session token:", err);
  }

  return headers;
}

export interface ApiRequestOptions extends RequestInit {
  timeout?: number;
}

async function apiRequest<T = any>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  // Guarantee the endpoint is properly resolved under /api/v1
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint.slice(1) : endpoint;
  const url = `${API_BASE_URL.replace(/\/+$/, "")}/${cleanEndpoint}`;

  const defaultHeaders = await getAuthHeaders();
  const mergedOptions: RequestInit = {
    ...options,
    headers: {
      ...defaultHeaders,
      ...(options.headers || {}),
    },
  };

  const timeoutMs = options.timeout ?? 30000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...mergedOptions,
      signal: options.signal || controller.signal,
    });

    clearTimeout(timeoutId);

    const json = await response.json().catch(() => null);

    if (!response.ok || (json && json.success === false)) {
      const errMsg =
        json?.message ||
        `API request to ${cleanEndpoint} failed with status ${response.status}`;
      throw new ApiError(errMsg, response.status, json?.data);
    }

    // Unpack data wrapper if standard Express ApiResponse format
    if (json && typeof json === "object" && "data" in json) {
      return json.data as T;
    }

    return json as T;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err.name === "AbortError") {
      throw new ApiError(
        `Connection timed out while reaching the server. The backend may be waking up from sleep — please retry in a few moments.`,
        408
      );
    }
    throw err;
  }
}

// -------------------------------------------------------------
// Domain Specific API Modules
// -------------------------------------------------------------

export interface InstalmentPlanData {
  id: string;
  status: "ACTIVE" | "OVERDUE" | "FULLY_PAID" | "DEFAULTED";
  totalRegistrationFee: number;
  cumulativePaid: number;
  remainingBalance?: number;
  outstandingPrincipal?: number;
  totalOutstandingBalance?: number;
  totalOverdueCharges: number;
  overdueChargesPaid: number;
  unpaidOverdueCharges?: number;
  overdueSurcharge?: number;
  currentWeek: number;
  totalWeeks?: number;
  nextPaymentDueDate: string;
  isOverdue: boolean;
  currentAmountDue?: number;
  scheduledAmountDue?: number;
  standardAmountDue?: number;
  milestones: {
    day1Active?: boolean;
    sponsorBonus5kPaid?: boolean;
    starterPack10kReleased?: boolean;
    farmSlot15kAllocated?: boolean;
    m2k?: { amount: number; completed: boolean; label: string; description: string };
    m5k?: { amount: number; completed: boolean; label: string; description: string };
    m10k?: { amount: number; completed: boolean; label: string; description: string };
    m15k?: { amount: number; completed: boolean; label: string; description: string };
  };
  history?: Array<{
    id: string;
    amount: number;
    principalAmount: number;
    overdueChargeAmount: number;
    paymentMethod: string;
    reference: string;
    createdAt: string;
  }>;
}

// Marketplace RPCs return { success, message, ... }; treat success=false as an
// error so callers can rely on try/catch.
async function marketplaceRpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ApiError(error.message, 400, error);
  if (!data?.success) throw new ApiError(data?.message ?? "Action failed", 400, data);
  return data as { success: true; message?: string; status?: string; [key: string]: unknown };
}

export const apiClient = {
  /**
   * Health & ping checks
   * GET /api/v1/health
   */
  health: {
    check: () => apiRequest<{ service: string; version: string; status: string }>("health"),
  },

  /**
   * Member & Digital Green Card APIs
   * GET/POST /api/v1/member/...
   */
  member: {
    getProfile: (options?: ApiRequestOptions) => apiRequest<any>("member/profile", options),
    getDigitalCard: (options?: ApiRequestOptions) =>
      apiRequest<{
        id: string;
        fullName: string;
        email: string;
        phone: string;
        role: string;
        memberId: string;
        isVerified: boolean;
        issueDate: string;
        verificationUrl: string;
      }>("member/digital-card", options),
    activateGreenCard: (data: {
      paymentReference: string;
      amount?: number;
      sponsorId?: string;
    }) =>
      apiRequest<{
        memberId: string;
        fullName: string;
        email: string;
        alreadyActive: boolean;
        activatedAt: string;
      }>("member/activate-greencard", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    updateEmail: (newEmail: string) =>
      apiRequest<{ email: string }>("member/update-email", {
        method: "POST",
        body: JSON.stringify({ newEmail }),
      }),
    sendVerificationEmail: () =>
      apiRequest<{ email: string }>("member/send-verification-email", {
        method: "POST",
      }),
    confirmEmail: (token: string) =>
      apiRequest<{ success: boolean; email: string }>("member/confirm-email", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
    autoConfirm: (userId: string) =>
      apiRequest<{ confirmed: boolean }>("member/auto-confirm", {
        method: "POST",
        body: JSON.stringify({ userId }),
      }),
    verifyCard: (memberId: string) =>
      apiRequest<{
        id: string;
        fullName: string;
        email: string;
        phone: string;
        role: string;
        memberId: string;
        isVerified: boolean;
        points?: number;
        issueDate: string;
        verificationUrl: string;
      }>(`member/verify-card/${encodeURIComponent(memberId)}`),
  },

  /**
   * Genealogy & 5x7 Matrix APIs
   * GET /api/v1/genealogy/...
   */
  genealogy: {
    getMatrixTree: () =>
      apiRequest<{
        root: {
          userId: string;
          fullName: string;
          memberId: string;
          level: number;
          childrenCount: number;
          apexRoot: string;
        };
        children: Array<{
          userId: string;
          fullName: string;
          memberId: string;
          level: number;
          position: number;
        }>;
      }>("genealogy/matrix"),
    getQualifications: (options?: ApiRequestOptions) =>
      apiRequest<{
        directReferralWallet: {
          isWithdrawable: boolean;
          currentBalance: number;
          minThreshold: number;
          remainingToThreshold: number;
        };
        matrixSpilloverWallet: {
          isQualified: boolean;
          directReferralsCount: number;
          requiredReferrals: number;
          activePqv30d: number;
          requiredPqv: number;
          daysRemaining: number;
          status: "QUALIFIED" | "NEEDS_REFERRALS" | "NEEDS_PQV" | "NEEDS_BOTH";
        };
        commissionsSchedule: Array<{
          level: number;
          percentage: number;
          commissionAmount: number;
          requiredDirects: number;
          isUnlocked: boolean;
        }>;
        unlockedDepthLevel?: number;
        nextTierTarget?: {
          nextLevel: number;
          requiredDirects: number;
          remainingDirects: number;
          progressPercent: number;
          isMax: boolean;
        };
      }>("genealogy/qualifications", options),
    getHoldingTank: (options?: ApiRequestOptions) =>
      apiRequest<Array<{
        id: string;
        full_name: string;
        email: string;
        phone: string | null;
        member_id: string;
        created_at: string;
        holding_tank_expires_at: string;
        placement_status: string;
        remainingMinutes: number;
        formattedTimeRemaining: string;
        isExpired: boolean;
      }>>("genealogy/holding-tank", options),
    placeDownline: (data: { enrolleeId: string; placementParentId: string; position: number }) =>
      apiRequest<{
        success: boolean;
        enrolleeId: string;
        placementParentId: string;
        position: number;
        depth: number;
        message: string;
      }>("genealogy/place-downline", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    trackClick: (data: { sponsorCode: string; page?: string; path?: string; referrer?: string }) =>
      apiRequest<{ tracked: boolean }>("genealogy/track-click", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    getReferralStats: (options?: ApiRequestOptions) =>
      apiRequest<{
        totalClicks: number;
        uniqueVisitors: number;
        totalSignups: number;
        conversionRate: number;
        clicksByPage: Array<{ page: string; path: string; count: number }>;
        recentClicks: Array<{ id: string; created_at: string; page: string; path: string; userAgent: string | null }>;
      }>("genealogy/referral-stats", options),
  },

  /**
   * Dual Wallet & Financial Ledger APIs
   * GET /api/v1/wallet/...
   */
  wallet: {
    getSummary: (options?: ApiRequestOptions) =>
      apiRequest<{
        directReferralWallet: {
          balance: number;
          isWithdrawable: boolean;
          minThreshold: number;
          remainingToThreshold: number;
        };
        matrixSpilloverWallet: {
          balance: number;
          isQualified: boolean;
          directReferralsCount: number;
          requiredReferrals: number;
          activePqv30d: number;
          requiredPqv: number;
          daysRemaining: number;
          status: string;
        };
        coreDriverWallet?: {
          isCoreDriver: boolean;
          sharePerRegistration: number;
          totalEarned: number;
          availableBalance: number;
          registrationsCount: number;
        };
        totalEarnings: number;
        qualifications?: {
          hasGreenCard: boolean;
          hasFarmSlot: boolean;
          hasMushroomPower: boolean;
          totalSlots: number;
          isFullyQualified: boolean;
          missingConstituents: string[];
          qualifiedDirectsCount: number;
          isWithdrawalEligible: boolean;
        };
        advanceDebt?: {
          balance: number;
          total: number;
          repaid: number;
          isIndebted: boolean;
        };
      }>("wallet/summary", options),
    getLedger: (options?: ApiRequestOptions) => apiRequest<any[]>("wallet/ledger", options),
  },

  /**
   * Disbursal & Bank Withdrawal APIs
   * POST /api/v1/withdrawals/request
   */
  withdrawals: {
    getBanks: (options?: ApiRequestOptions) =>
      apiRequest<Array<{ name: string; code: string }>>("withdrawals/banks", options),
    resolveBank: (
      payload: { accountNumber: string; bankCode: string },
      options?: ApiRequestOptions
    ) =>
      apiRequest<{
        accountNumber: string;
        accountName: string;
        bankCode: string;
        profileName: string;
        nameMatches: boolean;
        matchedNames: string[];
        matchCount: number;
        requiredMatches: number;
        reason?: string;
      }>("withdrawals/resolve-bank", {
        ...options,
        method: "POST",
        body: JSON.stringify(payload),
      }),
    request: (payload: {
      walletType: "DIRECT_REFERRAL" | "MATRIX_SPILLOVER" | "WALLET" | string;
      amount: number;
      bankName: string;
      bankCode?: string;
      accountNumber: string;
      accountName: string;
    }) =>
      apiRequest<{
        id: string;
        amount: number;
        status: string;
        walletType: string;
      }>("withdrawals/request", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    saveBank: (
      payload: {
        bankName: string;
        bankCode: string;
        accountNumber: string;
        accountName?: string;
      },
      options?: ApiRequestOptions
    ) =>
      apiRequest<{
        bankName: string;
        bankCode: string;
        accountNumber: string;
        accountName: string;
        bankVerified: boolean;
        bankUpdatedAt: string;
      }>("withdrawals/save-bank", {
        ...options,
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },

  /**
   * LMS & Agronomy Courses APIs
   * GET /api/v1/courses/...
   */
  courses: {
    getAll: () => apiRequest<any[]>("courses"),
    getBySlug: (slug: string) => apiRequest<any>(`courses/${encodeURIComponent(slug)}`),
    completeLesson: (lessonId: string) =>
      apiRequest<any>(`courses/lessons/${encodeURIComponent(lessonId)}/progress`, {
        method: "POST",
      }),
  },

  /**
   * Executive Treasury & Operational Admin APIs
   * GET /api/v1/admin/...
   */
  admin: {
    getStats: () =>
      apiRequest<{
        totalMembers: number;
        activeSlots: number;
        activeGreenCards: number;
        farmGroupsCount: number;
        timestamp: string;
      }>("admin/stats"),
    getTreasuryAudit: () => apiRequest<any>("admin/treasury-audit"),
    verifySolvencyShield: (payload: { liquidBankBalance: number; withdrawalIds?: string[] }) =>
      apiRequest<{
        liquidBankBalance: number;
        totalPendingLiability: number;
        pendingWithdrawalCount: number;
        liquidityCoverageRatio: number;
        isSolvent: boolean;
        status: string;
        shortfall: number;
        clearedWithdrawalIds: string[];
        verifiedAt: string;
      }>("admin/withdrawals/solvency-shield", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    batchDisburseWithdrawals: (payload: { liquidBankBalance: number; withdrawalIds: string[] }) =>
      apiRequest<{
        disbursedCount: number;
        totalDisbursed: number;
        clearedIds: string[];
      }>("admin/withdrawals/batch-disburse", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },

  /**
   * Milestone 3: Farm Production Cycles & Harvests APIs
   * /api/v1/cycles/...
   */
  cycles: {
    getFarmGroups: () => apiRequest<any[]>("cycles/farm-groups"),
    getConfigs: () =>
      apiRequest<{
        ginger: { name: string; durationMonths: number; targetYieldPerSlotKg: number };
        mushroom: { name: string; durationMonths: number; targetYieldPerSlotKg: number };
      }>("cycles/configs"),
    getMySlots: () =>
      apiRequest<{
        totalPurchasedSlots: number;
        totalAssignedSlots: number;
        unassignedSlots: number;
        farmAllocations: Array<{
          farmId: string;
          farmName: string;
          category: string;
          slots: number;
          currentStage?: string;
          cycleNumber?: number;
        }>;
      }>("cycles/my-slots"),
    getFarmCycles: (farmGroupId: string) =>
      apiRequest<any[]>(`cycles/farm/${encodeURIComponent(farmGroupId)}`),
    draftCycleReport: (payload: {
      farmGroupId: string;
      cycleNumber?: number;
      cropType?: string;
      totalBagsFruiting?: number;
      totalYieldKg?: number;
      grossRevenue?: number;
      continuationCost?: number;
      notes?: string;
    }) =>
      apiRequest<any>("cycles/draft", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    approveCycleReport: (cycleId: string) =>
      apiRequest<any>(`cycles/${encodeURIComponent(cycleId)}/approve`, {
        method: "POST",
      }),
    distributeDividends: (cycleId: string) =>
      apiRequest<{
        cycleId: string;
        status: string;
        totalSlotsHeld: number;
        dividendPerSlot: number;
        slotOwnersPool: number;
        distributedCount: number;
      }>(`cycles/${encodeURIComponent(cycleId)}/distribute`, {
        method: "POST",
      }),
    calculateWaterfall: (payload: {
      farmGroupId: string;
      grossRevenue: number;
      operatingExpenses: number;
      memberSlots: Array<{ userId: string; memberId: string; slotsHeld: number }>;
    }) =>
      apiRequest<any>("cycles/calculate-waterfall", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },

  /**
   * Item 3.7: In-App Notifications Feed APIs
   * /api/v1/notifications/...
   */
  notifications: {
    getAll: (limit: number = 20, offset: number = 0) =>
      apiRequest<{
        notifications: Array<{
          id: string;
          title: string;
          message: string;
          type: string;
          is_read: boolean;
          action_url?: string;
          created_at: string;
          metadata?: Record<string, any>;
        }>;
        unreadCount: number;
      }>(`notifications?limit=${limit}&offset=${offset}`),
    markAsRead: (id: string) =>
      apiRequest<{ id: string; is_read: boolean }>(`notifications/${encodeURIComponent(id)}/read`, {
        method: "PATCH",
      }),
    markAllAsRead: () =>
      apiRequest<{ success: boolean }>("notifications/mark-all-read", {
        method: "POST",
      }),
  },

  /**
   * Unified Checkout Settlement Engine
   * POST /api/v1/checkout/settle
   */
  checkout: {
    settle: (data: {
      userId?: string;
      transactionId?: string;
      paymentReference: string;
      paymentMethod: "flutterwave" | "nomba" | "wallet" | "bank_transfer";
      amount: number;
      category?: string;
      slots?: number;
      isCombo?: boolean;
      isGreenCardOnly?: boolean;
      isStarterPack?: boolean;
      isFirstSlotPurchase?: boolean;
      isInstalmentInitial?: boolean;
      isInstalmentRepayment?: boolean;
    }) =>
      apiRequest<{
        success: boolean;
        transactionId: string;
        memberId?: string;
        greenCardActivated: boolean;
        slotsAllocated: number;
        orderId?: string;
        starterPackActivated: boolean;
        matrixPlaced: boolean;
        isInstalmentInitial?: boolean;
        instalmentPlanId?: string;
        isInstalmentRepayment?: boolean;
        instalmentPaymentId?: string;
        milestonesTriggered?: string[];
      }>("checkout/settle", {
        method: "POST",
        body: JSON.stringify(data),
        timeout: 60000,
      }),
    verify: (txId: string | number) =>
      apiRequest<{
        verified: boolean;
        status: string;
        settled?: boolean;
        alreadySettled?: boolean;
        result?: any;
      }>(`checkout/verify/${encodeURIComponent(String(txId))}`, {
        method: "GET",
        timeout: 20000,
      }),
    verifyPending: (options?: ApiRequestOptions) =>
      apiRequest<{
        settledCount: number;
        settledTransactions: Array<{
          txId: string | number;
          amount: number;
          plan?: string;
          details?: any;
        }>;
      }>("checkout/verify-pending", {
        ...options,
        method: "POST",
      }),
    guestInitiate: (data: {
      fullName: string;
      email: string;
      phone: string;
      amount: number;
      plan: "green_card" | "combo" | "installment";
      sponsorCode?: string;
      gateway?: "flutterwave" | "nomba";
      txRef?: string;
      userId?: string;
    }) =>
      apiRequest<{
        txRef: string;
        amount: number;
        email: string;
        phone: string;
        fullName: string;
        plan: "green_card" | "combo" | "installment";
        category: string;
        gateway?: "flutterwave" | "nomba";
        checkoutUrl?: string;
        flwPublicKey?: string;
        orderId?: string;
        sponsor: {
          name: string;
          code: string;
          id: string | null;
        };
      }>("checkout/guest-initiate", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    claimStatus: (txRef: string) =>
      apiRequest<{
        found: boolean;
        txId: number | string;
        txRef: string;
        isPaid: boolean;
        isClaimed: boolean;
        claimedUserId: string | null;
        amount: number;
        email: string;
        phone: string;
        fullName: string;
        plan: string;
        category: string;
        createdAt: string;
      }>("checkout/claim-status/" + encodeURIComponent(txRef), {
        method: "GET",
      }),
    claimAccount: (data: {
      txRef: string;
      email: string;
      password?: string;
      fullName: string;
      phone: string;
    }) =>
      apiRequest<{
        userId: string;
        email: string;
        fullName: string;
        memberId?: string;
        settlement: any;
        isExistingMember?: boolean;
        message?: string;
      }>("checkout/claim-account", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    resolveSponsor: (code: string) =>
      apiRequest<{
        found: boolean;
        id?: string;
        fullName?: string;
        referralCode?: string;
        memberId?: string;
      }>("auth/resolve-sponsor/" + encodeURIComponent(code.trim().toUpperCase()), {
        method: "GET",
      }),
  },

  /**
   * GreenCard Registration Weekly Instalment Plan API
   * /api/v1/instalments/...
   */
  instalments: {
    getMyPlan: () =>
      apiRequest<{
        hasPlan: boolean;
        plan: InstalmentPlanData | null;
      }>("instalments/my-plan"),

    payWithWallet: (amount: number) =>
      apiRequest<{
        plan: any;
        principalPaid: number;
        overduePaid: number;
        remainingBalance: number;
        isFullyPaid: boolean;
        triggeredMilestones: string[];
      }>("instalments/pay-wallet", {
        method: "POST",
        body: JSON.stringify({ amount }),
      }),

    recordGatewayPayment: (data: {
      amount: number;
      paymentMethod: "flutterwave" | "nomba" | "bank_transfer";
      reference: string;
      transactionId?: number;
    }) =>
      apiRequest<{
        plan: any;
        principalPaid: number;
        overduePaid: number;
        remainingBalance: number;
        isFullyPaid: boolean;
        triggeredMilestones: string[];
      }>("instalments/record-gateway-payment", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getAdminMetrics: () =>
      apiRequest<{
        totalPlans: number;
        activePlans: number;
        overduePlans: number;
        fullyPaidPlans: number;
        totalPrincipalCollected: number;
        totalOverdueChargesCollected: number;
        totalRevenueCollected: number;
        plans: Array<any>;
      }>("instalments/admin/metrics"),

    triggerOverdueScan: () =>
      apiRequest<{
        scanned: number;
        updated: number;
      }>("instalments/admin/trigger-overdue-scan", {
        method: "POST",
      }),
  },

  /**
   * Green Card Marketplace APIs (Supabase-native)
   * Reads go through `supabase` directly; money movement goes through atomic
   * Postgres RPCs and the `marketplace-verify-payment` Edge Function.
   * See docs/MARKETPLACE.md §5.
   */
  marketplace: {
    // ── Buyer ────────────────────────────────────────────────────────────────
    // One checkout may contain products from many vendors; the RPC splits it
    // into one order per vendor. The buyer is auth.uid(); every price, total
    // and the deposit are computed server-side.
    createCheckout: async (params: {
      items: Array<{ product_id: string; quantity: number; state?: string; ndc_id?: string }>;
      ndcId: string;
    }) => {
      const { data, error } = await supabase.rpc("marketplace_create_checkout", {
        p_items: params.items,
        p_ndc_id: params.ndcId,
      });
      if (error) throw new ApiError(error.message, 400, error);
      return data as {
        success: boolean;
        message?: string;
        group_id?: string;
        group_number?: string;
        total?: number;
        upfront_total?: number;
        orders?: Array<{ order_id: string; order_number: string; stall_id: string; total: number; escrow_upfront: number }>;
      };
    },

    // The Edge Function verifies with Flutterwave and identifies the buyer
    // from the session JWT (sent automatically by functions.invoke).
    verifyPayment: async (
      params:
        | { kind: "deposit"; groupId: string; reference: string }
        | { kind: "balance"; orderId: string; reference: string },
    ) => {
      const { data, error } = await supabase.functions.invoke(
        "marketplace-verify-payment",
        { body: params },
      );
      if (error) {
        // Non-2xx: surface the function's own message when there is one.
        let body: any = null;
        try {
          body = await (error as any)?.context?.json?.();
        } catch {
          body = null;
        }
        throw new ApiError(body?.message ?? error.message ?? "Payment verification failed", 400, body ?? error);
      }
      return data as { success: boolean; message?: string; status?: string; due?: number };
    },

    buyerReplacement: async (orderId: string, accept: boolean) =>
      marketplaceRpc("marketplace_buyer_replacement", { p_order_id: orderId, p_accept: accept }),

    // ── Vendor ───────────────────────────────────────────────────────────────
    vendorReplacement: async (orderId: string, offer: boolean) =>
      marketplaceRpc("marketplace_vendor_replacement", { p_order_id: orderId, p_offer: offer }),

    // Vendor marks the paid order's goods as dropped / handed to the NDC.
    vendorDispatch: async (orderId: string) =>
      marketplaceRpc("marketplace_vendor_dispatch", { p_order_id: orderId }),

    // ── NDC operator (or admin) ──────────────────────────────────────────────
    // Accepting a delivery also sets the delivery fee; the fee is required before
    // the buyer's balance becomes payable.
    ndcInspect: async (orderId: string, accept: boolean, note?: string, deliveryFee?: number) =>
      marketplaceRpc("marketplace_ndc_inspect", {
        p_order_id: orderId,
        p_accept: accept,
        p_note: note ?? null,
        p_delivery_fee: accept ? deliveryFee ?? null : null,
      }),

    // ── NDC registration (public → headquarters) ─────────────────────────────
    // Anyone can apply to register a new NDC under a headquarters. The email and
    // password they type become the login they will use once approved.
    submitNdcApplication: async (params: {
      headquartersId: string;
      name: string;
      applicantName: string;
      applicantEmail: string;
      password: string;
      state?: string | null;
      lga?: string | null;
      address?: string | null;
      capacity?: number | null;
      phone?: string | null;
      notes?: string | null;
    }) =>
      marketplaceRpc("ndc_submit_application", {
        p_headquarters_id: params.headquartersId,
        p_name: params.name,
        p_applicant_name: params.applicantName,
        p_applicant_email: params.applicantEmail,
        p_password: params.password,
        p_state: params.state ?? null,
        p_lga: params.lga ?? null,
        p_address: params.address ?? null,
        p_capacity: params.capacity ?? null,
        p_phone: params.phone ?? null,
        p_notes: params.notes ?? null,
      }),

    // A public applicant checks their own application status with the email and
    // password they registered with.
    lookupNdcApplications: async (email: string, password: string) =>
      marketplaceRpc("ndc_lookup_applications", {
        p_email: email,
        p_password: password,
      }),

    // Applies the time rules (late deductions, expired checkouts). Takes no
    // input, so it is safe for any signed-in user to trigger.
    processOverdue: async () => marketplaceRpc("marketplace_process_overdue", {}),

    setStallVerification: async (params: {
      stallId: string;
      status: "pending" | "verified" | "rejected";
      organicCertRef?: string | null;
    }) => {
      const { data, error } = await supabase.rpc("marketplace_set_stall_verification", {
        p_stall_id: params.stallId,
        p_status: params.status,
        p_organic_cert_ref: params.organicCertRef ?? null,
      });
      if (error) throw new ApiError(error.message, 500, error);
      return data as { success: boolean; message?: string; status?: string };
    },
  },
};

export default apiClient;

