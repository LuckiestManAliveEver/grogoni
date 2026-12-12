import { useState } from "react";
import {
  grogoniIdFromCommerceAddress,
  type CatalogueShareRequestResult
} from "@grogoni/shared-types";
import { postJson } from "./api-helpers";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { merchantCopy } from "./merchant-copy";

/**
 * "Omba" (docs/commerce/stock-sources.md): ask a shop that does not share its stock list yet to
 * share it. The shop's owners get one notice; nothing is shared until they turn sharing on.
 */
export default function AskShopToShare({ businessId }: { businessId: string }) {
  const copy = merchantCopy().stock.ask;
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  async function ask() {
    const wanted = address.trim();
    if (wanted.length === 0) return;
    setSending(true);
    setNote("");
    try {
      // The Grogoni ID form ("grogoni.name") is what lets the server load that one shop.
      const result = await postJson<CatalogueShareRequestResult>(
        `/businesses/${businessId}/catalogue-marketplace/requests`,
        { recipient: grogoniIdFromCommerceAddress(wanted) }
      );
      setNote(
        result.status === "sent"
          ? copy.sent(result.businessName)
          : copy.already(result.businessName)
      );
      if (result.status === "sent") setAddress("");
    } catch (error) {
      setNote(getUserFacingErrorMessage(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="soko-ask-shop"
      onSubmit={(event) => {
        event.preventDefault();
        void ask();
      }}
    >
      <strong>{copy.title}</strong>
      <small>{copy.hint}</small>
      <div className="row-actions">
        <label>
          {copy.label}
          <input
            value={address}
            inputMode="email"
            autoCapitalize="none"
            placeholder={copy.placeholder}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
        <button type="submit" disabled={sending || address.trim().length === 0}>
          {copy.button}
        </button>
      </div>
      {note.length > 0 ? (
        <p className="shell-note" role="status">
          {note}
        </p>
      ) : null}
    </form>
  );
}
