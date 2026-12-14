import type { Asset } from "../../shared/types";
import { api } from "../api";

// 保留各卡片的 img 布局，加载失败时不再发起网络请求。
const placeholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 72"><rect width="96" height="72" fill="#e5e7eb"/><path d="M35 46l10-13 7 9 4-5 6 9z" fill="#94a3b8"/><circle cx="56" cy="29" r="3" fill="#94a3b8"/></svg>')}`;

type ThumbnailAsset = Pick<Asset, "id" | "thumbUrl"> & Partial<Pick<Asset, "mimeType" | "url">>;

export function ChatThumbnail({ asset, alt = "" }: { asset: ThumbnailAsset; alt?: string }) {
  const src = api.assetUrl(asset.thumbUrl || (asset.mimeType === "image/svg+xml" && asset.url) || `/api/assets/${asset.id}/thumb`);
  return <img key={src} src={src} alt={alt} loading="lazy" decoding="async" onError={({ currentTarget }) => {
    if (currentTarget.getAttribute("src") !== placeholder) currentTarget.src = placeholder;
  }} />;
}
