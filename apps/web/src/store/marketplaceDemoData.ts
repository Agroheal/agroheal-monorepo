import type { MarketplaceProduct, MarketplaceStall, ProductStatePrice } from "@shared";

/**
 * DEV-ONLY sample catalogue.
 *
 * Lets the marketplace cards be exercised (stock, add-to-cart, wishlist) before
 * any real producer publishes a listing. It is injected by `fetchBrowse` only
 * when `import.meta.env.DEV` is true AND the database returned no products, so
 * it never appears in production or alongside real listings.
 */

const now = new Date().toISOString();

export const DEMO_STALL: MarketplaceStall = {
  id: "demo-stall",
  owner_id: "demo-owner",
  stall_type: "individual_farmer",
  farm_id: null,
  display_name: "Demo Harvest Farm",
  slug: "demo-harvest-farm",
  tier: "verified",
  bio: "Sample stall for testing the marketplace UI.",
  state: "Ogun",
  lga: "Abeokuta North",
  address: "Demo Farm Road",
  verification_status: "verified",
  organic_cert_ref: null,
  created_at: now,
  updated_at: now,
};

type DemoProductInput = Pick<
  MarketplaceProduct,
  "id" | "name" | "slug" | "category" | "tier" | "unit" | "price_per_unit" | "available_quantity" | "images"
> & { state_prices: ProductStatePrice[] };

function demoProduct(input: DemoProductInput): MarketplaceProduct {
  return {
    stall_id: DEMO_STALL.id,
    description: "Sample listing for testing the marketplace cards.",
    harvest_schedule: "Weekly",
    status: "active",
    proposed_price: input.price_per_unit,
    supplier_price: input.price_per_unit,
    price_status: "approved",
    price_note: null,
    created_at: now,
    updated_at: now,
    ...input,
  };
}

export const DEMO_PRODUCTS: MarketplaceProduct[] = [
  demoProduct({
    id: "demo-product-tomatoes",
    name: "Fresh Tomatoes",
    slug: "demo-fresh-tomatoes",
    category: "vegetables",
    tier: "organic",
    unit: "kg",
    price_per_unit: 1200,
    available_quantity: 500,
    state_prices: [
      { state: "Lagos", price: 1300 },
      { state: "Ogun", price: 1200 },
    ],
    images: [
      "https://coresg-normal.trae.ai/api/ide/v1/text_to_image?prompt=fresh%20ripe%20red%20tomatoes%20in%20a%20woven%20basket%20on%20a%20farm%20table%2C%20natural%20lighting&image_size=landscape_4_3",
    ],
  }),
  demoProduct({
    id: "demo-product-maize",
    name: "Yellow Maize",
    slug: "demo-yellow-maize",
    category: "grains",
    tier: "organic",
    unit: "kg",
    price_per_unit: 900,
    available_quantity: 1000,
    state_prices: [
      { state: "Lagos", price: 950 },
      { state: "Ogun", price: 900 },
      { state: "Oyo", price: 880 },
    ],
    images: [
      "https://coresg-normal.trae.ai/api/ide/v1/text_to_image?prompt=dried%20yellow%20maize%20corn%20cobs%20in%20an%20open%20sack%20at%20a%20farm%20harvest%2C%20natural%20lighting&image_size=landscape_4_3",
    ],
  }),
  demoProduct({
    id: "demo-product-peppers",
    name: "Red Peppers",
    slug: "demo-red-peppers",
    category: "vegetables",
    tier: "verified",
    unit: "kg",
    price_per_unit: 1500,
    available_quantity: 300,
    state_prices: [
      { state: "Lagos", price: 1600 },
      { state: "Ogun", price: 1500 },
    ],
    images: [
      "https://coresg-normal.trae.ai/api/ide/v1/text_to_image?prompt=fresh%20red%20bell%20peppers%20piled%20in%20a%20basket%20at%20a%20market%20stall%2C%20natural%20lighting&image_size=landscape_4_3",
    ],
  }),
];
