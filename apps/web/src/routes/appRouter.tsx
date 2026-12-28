import { createBrowserRouter, Outlet, Navigate, useLocation } from "react-router-dom";

// Page & Layout Imports
import Home from "@/page/website/Home";
import Layout from "@/components/layout/Layout";
import Error from "@/page/error/Error";
import About from "@/page/website/About";
import HowItWorks from "@/page/website/HowItWorks";
import PresentationGuide from "@/page/website/PresentationGuide";
import LockedReservesGuide from "@/page/website/LockedReservesGuide";
import Careers from "@/page/website/Careers";
import Login from "@/page/website/Login";
import Signup from "@/page/website/Signup";
import BuySlots from "@/page/website/Slots/BuySlots";
import MyFarmSlots from "@/page/website/Slots/MyFarmSlots";
import Courses from "@/page/website/Courses/Courses";
import Dashboard from "@/page/website/dashboard/Dashboard";
import SingleCoursePage from "@/page/website/Courses/CoursesDetails";
import ProtectedRoute from "./ProtectedRoutes";
import RequireSubscription from "./RequireSubscription";
import DashboardLayout from "@/components/layout/DashboardLayout";
import Checkout from "@/page/website/Slots/Checkout";
import DashboardError from "@/page/error/DashboardError";
import ForgotPasswordForm from "@/page/ForgotPassword";
import UpdatePasswordForm from "@/page/UpdatePassword";
import LegacyLogin from "@/page/website/LegacyLogin";
import ConfirmEmail from "@/page/ConfirmEmail";
import ProfileComponent from "@/page/website/dashboard/Profile";
import Legal from "@/page/website/Legal";
import RoadmapGuide from "@/page/website/dashboard/RoadmapGuide";
import CreateFarmGroup from "@/page/website/dashboard/CreateFarmGroup";
import FarmRecordsView from "@/page/website/dashboard/FarmRecordsView";
import KinDetails from "@/page/website/dashboard/KinDetails";
import OtherPayments from "@/page/website/dashboard/OtherPayments";
import MushroomVillage from "@/page/website/dashboard/MushroomVillage";
import CompoundReferrals from "@/page/website/dashboard/CompoundReferrals";
import FarmManagement from "@/page/group-farm/FarmManagement";
import GreenCardCommunity from "@/page/website/dashboard/GreenCardCommunity";
import VerifyCard from "@/page/website/VerifyCard";
import TransactionLedger from "@/page/website/dashboard/TransactionLedger";
import ConsumerNetwork from "@/page/website/dashboard/ConsumerNetwork";
import ProducerNetwork from "@/page/website/dashboard/ProducerNetwork";
import KnowledgeBase from "@/page/website/dashboard/KnowledgeBase";
import CustomerService from "@/page/website/dashboard/CustomerService";
import NotificationsPage from "@/page/website/dashboard/NotificationsPage";

// Green Card Marketplace (public browse + member dashboard)
import MarketplaceBrowse from "@/page/website/marketplace/MarketplaceBrowse";
import MarketplaceProductDetail from "@/page/website/marketplace/MarketplaceProductDetail";
import MarketplaceStallDetail from "@/page/website/marketplace/MarketplaceStallDetail";
import MarketplaceWishlist from "@/page/website/marketplace/MarketplaceWishlist";
import BecomeNdc from "@/page/website/BecomeNdc";
import BecomeProducer from "@/page/website/dashboard/marketplace/BecomeProducer";
import MyStall from "@/page/website/dashboard/marketplace/MyStall";
import MarketplaceCart from "@/page/website/dashboard/marketplace/MarketplaceCart";
import MarketplaceCheckout from "@/page/website/dashboard/marketplace/MarketplaceCheckout";
import MarketplaceOrders from "@/page/website/dashboard/marketplace/MarketplaceOrders";
import { MembershipLockedView } from "@/components/marketplace/MembershipLockedView";

// NDC Operator Portal (one login, dedicated top-nav interface)
import NdcLayout from "@/page/ndc/NdcLayout";
import NdcOverview from "@/page/ndc/NdcOverview";
import NdcOrders from "@/page/ndc/NdcOrders";
import NdcApplications from "@/page/ndc/NdcApplications";
import NdcCentres from "@/page/ndc/NdcCentres";

import CoursesBridge from "@/page/website/CoursesBridge";
import FarmSlotsBridge from "@/page/website/FarmSlotsBridge";
import AffiliateBridge from "@/page/website/AffiliateBridge";
import GreenCardCampaign from "@/page/website/funnels/GreenCardCampaign";
import ClaimAccount from "@/page/website/checkout/ClaimAccount";
import SupportWidget from "@/components/support/SupportWidget";

export {
  MARKETING_DESTINATIONS,
  DEFAULT_MARKETING_DESTINATION,
  getDestinationById,
  getDestinationByPath,
  type MarketingDestinationRoute,
  type MarketingCategory,
} from "./marketingRoutes";


const PreservedPayRedirect: React.FC = () => {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  searchParams.set("pay", "true");
  return <Navigate to={`/gc?${searchParams.toString()}`} replace />;
};

const PreservedGcRedirect: React.FC = () => {
  const location = useLocation();
  return <Navigate to={`/gc${location.search}`} replace />;
};

// Site-wide shell: renders every route plus the floating customer-support
// launcher, so the support icon appears on all pages without touching layouts.
const RootShell: React.FC = () => (
  <>
    <Outlet />
    <SupportWidget />
  </>
);

export const appRouter = createBrowserRouter([
  {
    element: <RootShell />,
    children: [
  // Dedicated Campaign & Marketing Funnel Routes (Standalone full-bleed layout)
  {
    path: "/gc",
    element: <GreenCardCampaign />,
    errorElement: <Error />,
  },
  {
    path: "/pay",
    element: <PreservedPayRedirect />,
  },
  {
    path: "/join/pay",
    element: <PreservedPayRedirect />,
  },
  {
    path: "/claim",
    element: <ClaimAccount />,
    errorElement: <Error />,
  },
  {
    path: "/join",
    element: <PreservedGcRedirect />,
  },
  {
    path: "/join/gc",
    element: <PreservedGcRedirect />,
  },
  {
    path: "/join/funnel1",
    element: <PreservedGcRedirect />,
  },
  {
    path: "/in",
    element: <Navigate to="/dashboard/checkout?plan=instalment&bundle=starter" replace />,
  },
  {
    path: "/legacy/login",
    element: <LegacyLogin />,
  },
  {
    path: "/farm/login",
    element: <Navigate to="/legacy/login" replace />,
  },

  // Public Marketing & Informational Routes
  {
    path: "/",
    element: <Layout />,
    errorElement: <Error />,
    children: [
      { index: true, element: <MarketplaceBrowse /> },
      { path: "home", element: <Home /> },
      { path: "about", element: <About /> },
      { path: "how-it-works", element: <HowItWorks /> },
      { path: "how-it-works/presentation", element: <PresentationGuide /> },
      { path: "how-it-works/presentation-text", element: <Navigate to="/how-it-works/presentation" replace /> },
      { path: "how-it-works/locked-withdrawals", element: <LockedReservesGuide /> },
      { path: "how-it-works/locked-reserves", element: <Navigate to="/how-it-works/locked-withdrawals" replace /> },
      { path: "how-it-works/on-locked-withdrawals", element: <Navigate to="/how-it-works/locked-withdrawals" replace /> },
      { path: "courses", element: <CoursesBridge /> },
      { path: "farm-slots", element: <FarmSlotsBridge /> },
      { path: "slots", element: <FarmSlotsBridge /> },
      { path: "affiliate", element: <AffiliateBridge /> },
      { path: "careers", element: <Careers /> },
      { path: "legal", element: <Legal /> },
      { path: "privacy", element: <Legal /> },
      { path: "terms", element: <Legal /> },
      { path: "signin", element: <Login /> },
      { path: "signup", element: <Signup /> },
      { path: "forgot-password", element: <ForgotPasswordForm /> },
      { path: "reset-password", element: <UpdatePasswordForm /> },
      { path: "confirm-email", element: <ConfirmEmail /> },
      { path: "verify-email", element: <ConfirmEmail /> },
      { path: "verify-card/:memberId", element: <VerifyCard /> },
      { path: "subscribe", element: <Navigate to="/signup" replace /> },
      { path: "become-ndc", element: <BecomeNdc /> },

      // Green Card Marketplace (public browse)
      { path: "marketplace", element: <MarketplaceBrowse /> },
      { path: "marketplace/product/:slug", element: <MarketplaceProductDetail /> },
      { path: "marketplace/stall/:slug", element: <MarketplaceStallDetail /> },
      { path: "marketplace/wishlist", element: <MarketplaceWishlist /> },
      // Anyone can open the cart; checkout asks them to sign in.
      {
        path: "marketplace/cart",
        element: (
          <div className="min-h-screen bg-gray-50 pt-24 md:pt-28">
            <MarketplaceCart />
          </div>
        ),
      },
    ],
  },

  // Farm Management Route (Session Protected)
  {
    path: "/:farmSlug",
    element: (
      <ProtectedRoute>
        <FarmManagement />
      </ProtectedRoute>
    ),
  },

  // Member Portal & Dashboard Routes (Session Protected)
  {
    element: (
      <ProtectedRoute>
        <DashboardLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        path: "/dashboard/green-card",
        element: <Navigate to="/dashboard/profile/green-card" replace />,
      },

      // Core dashboard area is accessible to all registered members (both subscribed
      // and unsubscribed). Unsubscribed members can track their referral link, organogram,
      // and accumulating wallet earnings. Specific paid features (courses, farm tools, green card)
      // are individually paywalled with RequireSubscription.
      {
        path: "/dashboard",
        element: <Outlet />,
        errorElement: <DashboardError />,
        children: [
          { index: true, element: <Dashboard /> },
          { path: "notifications", element: <NotificationsPage /> },
          { path: "transactions", element: <TransactionLedger /> },
          { path: "wallet", element: <Navigate to="/dashboard/transactions" replace /> },

          // Farm Operations (strict nested domain structure)
          {
            path: "farm-operations",
            element: (
              <Navigate to="/dashboard/farm-operations/buy-slots" replace />
            ),
          },
          { path: "farm-operations/buy-slots", element: <BuySlots /> },
          { path: "farm-operations/my-slots", element: <MyFarmSlots /> },

          // My Network (strict nested domain structure)
          { path: "my-network", element: <CompoundReferrals /> },
          { path: "my-network/producer", element: <ProducerNetwork /> },
          { path: "my-network/consumer", element: <ConsumerNetwork /> },

          // Green Card Marketplace (member operations)
          { path: "marketplace", element: <Navigate to="/marketplace" replace /> },
          { path: "marketplace/become-producer", element: (
            <RequireSubscription lockedView={<MembershipLockedView />}>
              <BecomeProducer />
            </RequireSubscription>
          ) },
          { path: "marketplace/my-stall", element: (
            <RequireSubscription lockedView={<MembershipLockedView />}>
              <MyStall />
            </RequireSubscription>
          ) },
          { path: "marketplace/cart", element: <MarketplaceCart /> },
          { path: "marketplace/wishlist", element: <MarketplaceWishlist variant="dashboard" /> },
          { path: "marketplace/checkout", element: <MarketplaceCheckout /> },
          { path: "marketplace/orders", element: <MarketplaceOrders /> },
          { path: "marketplace/ndc", element: <Navigate to="/ndc" replace /> },

          // Profile & Green Card (strict nested domain structure)
          { path: "profile", element: <ProfileComponent /> },
          {
            path: "profile/green-card",
            element: (
              <RequireSubscription>
                <GreenCardCommunity />
              </RequireSubscription>
            ),
          },

          { path: "checkout", element: <Checkout /> },
          {
            path: "courses",
            element: (
              <RequireSubscription>
                <Courses />
              </RequireSubscription>
            ),
          },
          {
            path: "courses/:slug",
            element: (
              <RequireSubscription>
                <SingleCoursePage />
              </RequireSubscription>
            ),
          },
          { path: "group-farm-accounts", element: <Navigate to="/legacy/group-farm-accounts" replace /> },
          { path: "create-farm-group", element: <Navigate to="/legacy/create-farm-group" replace /> },
          { path: "farm-admin", element: <Navigate to="/legacy/group-farm-accounts" replace /> },
          { path: "roadmap-guide", element: <RoadmapGuide /> },
          { path: "other-payments", element: <Navigate to="/legacy/other-payments" replace /> },
          { path: "mushroom-village", element: <Navigate to="/legacy/mushroom-village" replace /> },
          { path: "kin", element: <KinDetails /> },
          { path: "legal", element: <Legal /> },
          { path: "help/knowledge-base", element: <KnowledgeBase /> },
          { path: "help/customer-service", element: <CustomerService /> },

          // Legacy & Unprefixed Aliases (Prevents 404s)
          { path: "my-slots", element: <Navigate to="/dashboard/farm-operations/my-slots" replace /> },
          { path: "buy-slots", element: <Navigate to="/dashboard/farm-operations/buy-slots" replace /> },
          { path: "slots", element: <Navigate to="/dashboard/farm-operations/buy-slots" replace /> },
          { path: "manage-slots", element: <Navigate to="/dashboard/farm-operations/my-slots" replace /> },
          { path: "slots-subscription", element: <Navigate to="/dashboard/farm-operations/my-slots" replace /> },
          { path: "compound-referrals", element: <Navigate to="/dashboard/my-network" replace /> },
          { path: "matrix", element: <Navigate to="/dashboard/my-network" replace /> },
          { path: "how-it-works", element: <Navigate to="/how-it-works" replace /> },
          { path: "how-it-works/presentation", element: <PresentationGuide /> },
          { path: "locked-withdrawals", element: <Navigate to="/how-it-works/locked-withdrawals" replace /> },
          { path: "locked-reserves", element: <Navigate to="/how-it-works/locked-withdrawals" replace /> },
          { path: "in", element: <Navigate to="/dashboard/checkout?plan=instalment&bundle=starter" replace /> },
        ],
      },

      // Dedicated Legacy Portal Routes
      {
        path: "/legacy",
        element: <Outlet />,
        errorElement: <DashboardError />,
        children: [
          { index: true, element: <Navigate to="/legacy/group-farm-accounts" replace /> },
          {
            path: "group-farm-accounts",
            element: <FarmRecordsView />,
          },
          { path: "create-farm-group", element: <CreateFarmGroup /> },
          { path: "farm-admin", element: <FarmRecordsView /> },
          { path: "other-payments", element: <OtherPayments /> },
          { path: "mushroom-village", element: <MushroomVillage /> },
          { path: "kin", element: <KinDetails /> },
          { path: "roadmap-guide", element: <RoadmapGuide /> },
          { path: "transactions", element: <TransactionLedger defaultMode="legacy" /> },
          { path: "dashboard/transactions", element: <TransactionLedger defaultMode="legacy" /> },
          { path: "wallet", element: <Navigate to="/legacy/dashboard/transactions" replace /> },
        ],
      },
    ],
  },

  // NDC Operator Portal — one login, sidebar-free top-nav interface.
  // Any account assigned as an operator on a centre gets in; the centre
  // switcher flips the whole portal between the centres it operates.
  {
    path: "/ndc",
    element: (
      <ProtectedRoute>
        <NdcLayout />
      </ProtectedRoute>
    ),
    errorElement: <Error />,
    children: [
      { index: true, element: <NdcOverview /> },
      { path: "orders", element: <NdcOrders /> },
      { path: "applications", element: <NdcApplications /> },
      { path: "centres", element: <NdcCentres /> },
    ],
  },
    ],
  },
]);

export default appRouter;
