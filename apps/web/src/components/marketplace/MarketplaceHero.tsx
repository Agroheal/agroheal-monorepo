import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  ShieldCheck,
  Sprout,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  MARKETPLACE_BALANCE_WINDOW_HOURS,
  MARKETPLACE_ESCROW_BALANCE_PERCENT,
  MARKETPLACE_ESCROW_UPFRONT_PERCENT,
  PRODUCT_TIER_LABELS,
  STALL_TYPE_LABELS,
} from "@shared";
import type { MarketplaceStall } from "@shared";

const VEG_IMAGE =
  "https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&w=800&q=80";
const FARM_IMAGE =
  "https://images.unsplash.com/photo-1500937386664-56d1dfef3854?auto=format&fit=crop&w=800&q=80";

type HeroSlide =
  | {
      kind: "promo";
      id: string;
      eyebrow: string;
      title: string;
      image: string;
      cta: { label: string; href: string };
    }
  | {
      kind: "info";
      id: string;
      eyebrow: string;
      title: string;
      points: string[];
      icon: LucideIcon;
    }
  | { kind: "stall"; id: string; stall: MarketplaceStall };

const BASE_SLIDES: HeroSlide[] = [
  {
    kind: "promo",
    id: "promo-fresh",
    eyebrow: "Green Card Marketplace",
    title: "Fresh from verified producers",
    image: VEG_IMAGE,
    cta: { label: "Browse listings", href: "#marketplace-listings" },
  },
  {
    kind: "promo",
    id: "promo-bulk",
    eyebrow: "Bulk ordering",
    title: "Join a bulk order",
    image: FARM_IMAGE,
    cta: { label: "Browse listings", href: "#marketplace-listings" },
  },
  {
    kind: "info",
    id: "info-escrow",
    eyebrow: "How it works",
    title: "Escrow-protected orders",
    points: [
      `${MARKETPLACE_ESCROW_UPFRONT_PERCENT}% upfront to place an order`,
      `${MARKETPLACE_ESCROW_BALANCE_PERCENT}% released after NDC verification`,
      `${MARKETPLACE_BALANCE_WINDOW_HOURS}h to pay the balance`,
    ],
    icon: ShieldCheck,
  },
  {
    kind: "info",
    id: "info-tiers",
    eyebrow: "Supply tiers",
    title: "Verified supply",
    points: [
      `${PRODUCT_TIER_LABELS.organic} — certified organic`,
      `${PRODUCT_TIER_LABELS.verified} — authentic & traceable`,
    ],
    icon: Sprout,
  },
];

/** Compact multi-up hero carousel for the public marketplace browse page. */
export function MarketplaceHero({ stalls }: { stalls: MarketplaceStall[] }) {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);

  const slides = useMemo<HeroSlide[]>(() => {
    const spotlights: HeroSlide[] = stalls.slice(0, 6).map((stall) => ({
      kind: "stall",
      id: `stall-${stall.id}`,
      stall,
    }));
    return [...BASE_SLIDES, ...spotlights];
  }, [stalls]);

  // Auto-advance; pauses while the pointer is over the carousel.
  useEffect(() => {
    if (!api || paused) return;
    const id = setInterval(() => api.scrollNext(), 4000);
    return () => clearInterval(id);
  }, [api, paused]);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);
    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);

  return (
    <section className="mb-6">
      <div
        className="relative"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <Carousel
          setApi={setApi}
          opts={{ loop: true, align: "start" }}
          className="w-full"
        >
          <CarouselContent>
            {slides.map((slide) => (
              <CarouselItem
                key={slide.id}
                className="basis-full sm:basis-1/2 lg:basis-1/3"
              >
                {slide.kind === "promo" ? (
                  <div className="group relative h-[200px] w-full overflow-hidden rounded-2xl sm:h-[220px]">
                    <img
                      src={slide.image}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-4">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#d1ef75]">
                        {slide.eyebrow}
                      </span>
                      <h3 className="mt-0.5 text-lg font-extrabold leading-tight text-white">
                        {slide.title}
                      </h3>
                      <a
                        href={slide.cta.href}
                        className="mt-2 inline-flex w-fit items-center rounded-lg bg-[#2e7d32] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#1b5e20]"
                      >
                        {slide.cta.label}
                      </a>
                    </div>
                  </div>
                ) : slide.kind === "info" ? (
                  <div className="relative flex h-[200px] w-full flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-700 to-emerald-900 p-4 text-white sm:h-[220px]">
                    <slide.icon className="absolute right-4 top-4 h-6 w-6 text-[#d1ef75]" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#d1ef75]">
                      {slide.eyebrow}
                    </span>
                    <h3 className="mt-0.5 text-lg font-extrabold leading-tight">
                      {slide.title}
                    </h3>
                    <ul className="mt-1.5 space-y-1 text-xs text-white/85">
                      {slide.points.map((point) => (
                        <li key={point} className="flex items-start gap-1.5">
                          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#d1ef75]" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="relative flex h-[200px] w-full flex-col justify-end overflow-hidden rounded-2xl border border-green-800/40 bg-gradient-to-br from-[#051c0e] to-[#072d17] p-4 text-white sm:h-[220px]">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#d1ef75]">
                      {STALL_TYPE_LABELS[slide.stall.stall_type]}
                    </span>
                    <h3 className="mt-0.5 text-lg font-extrabold leading-tight">
                      {slide.stall.display_name}
                    </h3>
                    {slide.stall.state && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-white/70">
                        <MapPin className="h-3.5 w-3.5" />
                        {slide.stall.state}
                        {slide.stall.lga ? `, ${slide.stall.lga}` : ""}
                      </p>
                    )}
                    <Link
                      to={`/marketplace/stall/${slide.stall.slug}`}
                      className="mt-2 inline-flex w-fit items-center rounded-lg border border-white/30 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white hover:text-green-950"
                    >
                      View stall
                    </Link>
                  </div>
                )}
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>

        {/* Arrows */}
        <button
          type="button"
          onClick={() => api?.scrollPrev()}
          aria-label="Previous slide"
          className="absolute -left-3 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 shadow-md transition hover:bg-gray-50 lg:flex"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => api?.scrollNext()}
          aria-label="Next slide"
          className="absolute -right-3 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 shadow-md transition hover:bg-gray-50 lg:flex"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Dots */}
      <div className="mt-3 flex justify-center gap-1.5">
        {slides.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            onClick={() => api?.scrollTo(index)}
            aria-label={`Go to slide ${index + 1}`}
            className={`h-1.5 rounded-full transition-all ${
              index === current ? "w-5 bg-emerald-600" : "w-1.5 bg-gray-300 hover:bg-gray-400"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
