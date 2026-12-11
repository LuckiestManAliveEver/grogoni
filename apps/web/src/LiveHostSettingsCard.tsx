import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  liveHostLimits,
  liveHostPhotoContentTypes,
  type LiveHostPhotoContentType,
  type LiveHostPronoun,
  type LiveHostSettingsInput,
  type LiveHostSettingsResponse
} from "@grogoni/shared-types";
import { fetchFreshJson, putJson } from "./api-helpers";
import { getErrorMessage } from "./chat-message-plumbing";
import { apiUrl } from "./live-host/live-stream-url";
import "./live-host.css";

/**
 * The owner's AI live host (docs/commerce/live-host.md): a photo of a real person who agreed to
 * it, what the photo shows, and facts the host may say. Buyers see Watch live on the storefront
 * once there is a photo and the platform has live hosts turned on.
 */
export function LiveHostSettingsCard(props: { businessId: string }) {
  const path = `/businesses/${encodeURIComponent(props.businessId)}/live-host`;
  const [settings, setSettings] = useState<LiveHostSettingsResponse | null>(null);
  const [name, setName] = useState("");
  const [pronoun, setPronoun] = useState<LiveHostPronoun>("she");
  const [look, setLook] = useState("");
  const [shopNotes, setShopNotes] = useState("");
  const [photo, setPhoto] = useState<{
    contentType: LiveHostPhotoContentType;
    contentBase64: string;
    preview: string;
  } | null>(null);
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchFreshJson<LiveHostSettingsResponse>(path)
      .then((next) => {
        if (!alive) return;
        setSettings(next);
        setName(next.profile?.name ?? "");
        setPronoun(next.profile?.pronoun ?? "she");
        setLook(next.profile?.look ?? "");
        setShopNotes(next.profile?.shopNotes ?? "");
        setConsent(next.profile !== null);
      })
      .catch((caught: unknown) => alive && setStatus(getErrorMessage(caught)));
    return () => {
      alive = false;
    };
  }, [path]);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!(liveHostPhotoContentTypes as readonly string[]).includes(file.type)) {
      setStatus("Choose a JPEG, PNG or WebP photo.");
      return;
    }
    if (file.size > liveHostLimits.photoMaxBytes) {
      setStatus("Choose a photo under 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      setPhoto({
        contentType: file.type as LiveHostPhotoContentType,
        contentBase64: result.slice(result.indexOf(",") + 1),
        preview: result
      });
      setStatus("");
    };
    reader.readAsDataURL(file);
  }

  async function save(settingsInput: LiveHostSettingsInput, done: string) {
    setSaving(true);
    setStatus("");
    try {
      const next = await putJson<LiveHostSettingsResponse>(
        path,
        settingsInput as unknown as Record<string, unknown>
      );
      setSettings(next);
      setPhoto(null);
      setStatus(done);
    } catch (caught) {
      setStatus(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!consent) {
      setStatus("Confirm the person in the photo agreed to be your live host.");
      return;
    }
    if (!photo && !settings?.photoUrl) {
      setStatus("Add a photo of your host.");
      return;
    }
    void save(
      {
        profile: { name, pronoun, look, shopNotes },
        ...(photo
          ? { photo: { contentType: photo.contentType, contentBase64: photo.contentBase64 } }
          : {})
      },
      "Live host saved."
    );
  }

  if (settings === null) return status ? <p className="shell-note">{status}</p> : null;

  const photoSrc = photo?.preview ?? (settings.photoUrl ? apiUrl(settings.photoUrl) : null);

  return (
    <form className="record-form" onSubmit={submit}>
      <div className="section-heading">
        <p className="eyebrow">Live host</p>
        <h3>AI live host</h3>
      </div>
      <p className="shell-note">
        An AI video host sells your in-stock products live on your storefront and answers
        buyers&apos; questions out loud, using only your product names, prices and the notes below.
        {settings.platformEnabled
          ? ""
          : " Live hosts are not switched on for Grogoni yet; your settings are saved for when they are."}
      </p>
      <label>
        Host name
        <input
          value={name}
          maxLength={liveHostLimits.nameMaxChars}
          onChange={(event) => setName(event.target.value)}
          required
        />
      </label>
      <label>
        Pronoun
        <select
          value={pronoun}
          onChange={(event) => setPronoun(event.target.value as LiveHostPronoun)}
        >
          <option value="she">She</option>
          <option value="he">He</option>
          <option value="they">They</option>
        </select>
      </label>
      <label>
        Host photo (chest up, facing the camera, 9:16 works best)
        <input type="file" accept={liveHostPhotoContentTypes.join(",")} onChange={choosePhoto} />
      </label>
      {photoSrc ? <img className="live-host-photo-preview" src={photoSrc} alt="Live host" /> : null}
      <label>
        What the photo shows
        <textarea
          value={look}
          maxLength={liveHostLimits.lookMaxChars}
          onChange={(event) => setLook(event.target.value)}
          placeholder="A woman in her thirties in a green kitenge top, standing behind a wooden counter of fresh fruit."
          required
        />
      </label>
      <label>
        Shop notes the host may say
        <textarea
          value={shopNotes}
          maxLength={liveHostLimits.shopNotesMaxChars}
          onChange={(event) => setShopNotes(event.target.value)}
          placeholder="We deliver within Westlands the same day. Open 8am to 8pm. Pay by M-Pesa."
        />
      </label>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        The person in this photo agreed to be shown as an AI live host for this shop.
      </label>
      <div className="storefront-share-actions">
        <button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save live host"}
        </button>
        {settings.profile ? (
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => void save({ profile: null }, "Live host removed.")}
          >
            Remove live host
          </button>
        ) : null}
      </div>
      {status ? (
        <p className="shell-note" role="status">
          {status}
        </p>
      ) : null}
    </form>
  );
}
