import type { AppReferenceItem } from "@cove/api-contract";

export function isLocalThumbnail(src?: string): src is string {
  return !!src && /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);
}

export function AppReferenceRecord({ item, showDetail = false }: { item: AppReferenceItem; showDetail?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 items-start justify-between gap-3">
      <span className="min-w-0 whitespace-pre-wrap break-words">
        <strong className="block">{item.label}</strong>
        {showDetail && item.detail && <span className="block text-muted-foreground">{item.detail}</span>}
        <span className="block">{item.content}</span>
      </span>
      {!!item.previews?.length && (
        <span className="flex max-w-[40%] shrink-0 gap-1">
          {item.previews.filter(preview => isLocalThumbnail(preview.image)).map(preview => (
            <span key={preview.label} className="min-w-0 text-xs">
              <img alt={preview.label} src={preview.image} loading="lazy" className="h-12 max-w-full rounded object-contain" />
              {preview.label}
            </span>
          ))}
        </span>
      )}
      {isLocalThumbnail(item.thumbnail) && (
        <img
          alt={`Thumbnail for ${item.label}`}
          src={item.thumbnail}
          width={128}
          height={96}
          loading="lazy"
          className="h-auto max-h-24 w-32 max-w-[32%] shrink-0 rounded-md object-contain"
        />
      )}
    </span>
  );
}
