import { useEffect, useMemo, useState } from "react";

import { AgrohealImages } from "@/constant/Image";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";

const FALLBACK_IMAGES = [
  AgrohealImages.Tomato,
  AgrohealImages.Pepper,
  AgrohealImages.Maize,
  AgrohealImages.Cucumber,
  AgrohealImages.WaterMelon,
];

const AuthSidebar = () => {
  const products = useMarketplaceStore((s) => s.products);
  const fetchBrowse = useMarketplaceStore((s) => s.fetchBrowse);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    void fetchBrowse();
  }, [fetchBrowse]);

  // Prefer real product images from the backend; fall back to bundled produce shots.
  const images = useMemo(() => {
    const fromProducts = products.flatMap((p) => p.images ?? []).filter(Boolean);
    return fromProducts.length > 0 ? fromProducts.slice(0, 8) : FALLBACK_IMAGES;
  }, [products]);

  useEffect(() => {
    setCurrent(0);
  }, [images.length]);

  useEffect(() => {
    if (images.length <= 1) return;
    const id = setInterval(() => {
      setCurrent((c) => (c + 1) % images.length);
    }, 3500);
    return () => clearInterval(id);
  }, [images.length]);

  return (
    <div className="relative hidden h-full max-h-screen w-full bg-white p-3 lg:flex lg:w-[48%] xl:w-[50%] xl:p-4">
      <div className="relative h-full w-full overflow-hidden rounded-3xl bg-emerald-950">
        {images.map((src, index) => (
          <img
            key={`${src}-${index}`}
            src={src}
            alt=""
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
              index === current ? "opacity-100" : "opacity-0"
            }`}
          />
        ))}

        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1.5">
          {images.map((src, index) => (
            <button
              key={`${src}-dot-${index}`}
              type="button"
              onClick={() => setCurrent(index)}
              aria-label={`Go to image ${index + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                index === current ? "w-5 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export { AuthSidebar };
export default AuthSidebar;
