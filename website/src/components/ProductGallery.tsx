"use client"

import * as React from "react"
import Image from "next/image"
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselPrevious,
  CarouselNext,
  type CarouselApi,
} from "@/components/ui/carousel"
import { cn } from "@/lib/utils"
import { illustrations, slugToKind } from "@/components/ui/ProductIllustration"

interface ProductGalleryProps {
  images: string[]
  productName: string
  slug: string
}

function IllustrationFallback({ slug }: { slug: string }) {
  const Illustration = illustrations[slugToKind(slug)]
  return (
    <div className="w-full h-full flex items-center justify-center bg-[var(--sand)]">
      <div className="w-[55%]">
        <Illustration />
      </div>
    </div>
  )
}

export function ProductGallery({ images, productName, slug }: ProductGalleryProps) {
  const [api, setApi] = React.useState<CarouselApi>()
  const [current, setCurrent] = React.useState(0)
  const [failedImages, setFailedImages] = React.useState<Set<number>>(new Set())

  const markFailed = (i: number) =>
    setFailedImages(prev => new Set(prev).add(i))

React.useEffect(() => {
    if (!api) return
    const onSelect = () => setCurrent(api.selectedScrollSnap())
    api.on("select", onSelect)
    return () => { api.off("select", onSelect) }
  }, [api])

  if (images.length === 0) {
    return (
      <div className="relative rounded-xl overflow-hidden mb-3 aspect-[16/10]">
        <IllustrationFallback slug={slug} />
      </div>
    )
  }

  return (
    <div>
      <div className="relative rounded-xl overflow-hidden mb-3">
        <Carousel setApi={setApi} opts={{ loop: true }} className="w-full">
          <CarouselContent>
            {images.map((src, i) => (
              <CarouselItem key={i}>
                <div className="relative aspect-[16/10]" style={{ position: "relative" }}>
                  {failedImages.has(i) ? (
                    <IllustrationFallback slug={slug} />
                  ) : (
                    <Image
                      src={src}
                      alt={`${productName} — фото ${i + 1}`}
                      fill
                      className="object-cover"
                      sizes="(max-width: 768px) 100vw, 50vw"
                      priority={i === 0}
                      onError={() => markFailed(i)}
                    />
                  )}
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious className="left-3 top-1/2 -translate-y-1/2 bg-transparent hover:bg-white/20 border-none text-white" />
          <CarouselNext className="right-3 top-1/2 -translate-y-1/2 bg-transparent hover:bg-white/20 border-none text-white" />
        </Carousel>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {images.map((src, i) => (
          <button
            key={i}
            onClick={() => api?.scrollTo(i)}
            className={cn(
              "relative aspect-[4/3] rounded-lg overflow-hidden border-2 transition-all cursor-pointer",
              current === i
                ? "border-accent opacity-100"
                : "border-transparent opacity-60 hover:opacity-90"
            )}
            style={{ position: "relative" }}
          >
            {failedImages.has(i) ? (
              <IllustrationFallback slug={slug} />
            ) : (
              <Image
                src={src}
                alt=""
                fill
                className="object-cover"
                sizes="80px"
                onError={() => markFailed(i)}
              />
            )}
          </button>
        ))}
      </div>
    </div>
  )
}
