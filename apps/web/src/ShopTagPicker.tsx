import { useEffect, useState } from "react";
import { getJson } from "./api-helpers";
import { searchShopTags, shopTagChoices, type TaggableShop } from "./shop-tags";

/** The shops that match what is typed after "@"; the person's own shop comes first. */
export function ShopTagPicker({
  query,
  ownShop,
  onSelect
}: {
  query: string;
  ownShop: TaggableShop | null;
  onSelect: (handle: string) => void;
}) {
  const [shops, setShops] = useState<TaggableShop[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      searchShopTags(getJson, query).then(
        (found) => {
          if (!current) return;
          setShops(found);
          setFailed(false);
        },
        () => {
          if (current) setFailed(true);
        }
      );
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [query]);
  const isOwn = (shop: TaggableShop) => shop.grogoniId === ownShop?.grogoniId;
  const others = (shops ?? []).filter((shop) => !isOwn(shop));
  const choices = shopTagChoices(ownShop === null ? others : [ownShop, ...others])
    .filter(
      ({ handle, shop }) =>
        !isOwn(shop) || handle.includes(query.toLowerCase().replace(/[.-]/gu, "_"))
    )
    .slice(0, 8);
  return (
    <section className="hashtag-capability-picker" aria-label="Shops">
      <header>
        <strong>Tag a shop</strong>
        <span>Its own assistant answers here.</span>
      </header>
      <div className="hashtag-capability-list">
        {choices.length === 0 ? (
          <p role="status">
            {failed
              ? "The shops did not load."
              : shops === null
                ? "Looking for shops…"
                : `No shop matches @${query}.`}
          </p>
        ) : (
          choices.map(({ handle, shop }) => (
            <button key={shop.grogoniId} type="button" onClick={() => onSelect(handle)}>
              <span>
                <strong>@{handle}</strong>
                <small>{shop.businessName}</small>
              </span>
              <small>{isOwn(shop) ? "Your shop" : (shop.place ?? "")}</small>
            </button>
          ))
        )}
      </div>
    </section>
  );
}
