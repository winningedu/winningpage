interface ColumnBannerProps {
  src: string;
  alt: string;
}

export default function ColumnBanner({ src, alt }: ColumnBannerProps) {
  return (
    <div className="mx-auto w-full max-w-content px-5 pt-10 sm:px-8">
      <img
        src={src}
        alt={alt}
        className="aspect-4/3 w-full rounded-xl bg-[#F4F4F4] object-contain md:aspect-5/2"
      />
    </div>
  );
}
