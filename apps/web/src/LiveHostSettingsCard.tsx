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
import { getErrorMessage, startVoiceInput } from "./chat-message-plumbing";
import { apiUrl } from "./live-host/live-stream-url";
import { ownerLiveHostCopy } from "./live-host-copy";
import { merchantLanguage } from "./merchant-copy";
import "./live-host.css";

/**
 * The owner's AI live host (docs/commerce/live-host.md): a photo of a real person who agreed to
 * it, what the photo shows, and facts the host may say. Buyers see Watch live on the storefront
 * once there is a photo and the platform has live hosts turned on.
 */
/** Fills a long field by voice (mockup screen 26): what is said is added to what is typed. */
function SayItButton({
  label,
  lang,
  title,
  onText
}: {
  label: string;
  lang: string;
  title: string;
  onText: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  return (
    <button
      type="button"
      className="secondary live-host-say-it"
      aria-label={label}
      aria-pressed={listening}
      disabled={listening}
      onClick={() => {
        setListening(true);
        const recognition = startVoiceInput(
          (text) => text.trim() && onText(text.trim()),
          () => setListening(false),
          () => setListening(false),
          lang
        );
        if (recognition === null) setListening(false);
      }}
    >
      {title}
    </button>
  );
}

export function LiveHostSettingsCard(props: { businessId: string }) {
  const path = `/businesses/${encodeURIComponent(props.businessId)}/live-host`;
  const language = merchantLanguage();
  const copy = ownerLiveHostCopy(language);
  const speech = language === "sw" ? "sw-KE" : "en-KE";
  const append = (current: string, text: string, max: number) =>
    (current.trim() === "" ? text : `${current.trim()} ${text}`).slice(0, max);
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
      setStatus(copy.badPhoto);
      return;
    }
    if (file.size > liveHostLimits.photoMaxBytes) {
      setStatus(copy.bigPhoto);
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
      setStatus(copy.needConsent);
      return;
    }
    if (!photo && !settings?.photoUrl) {
      setStatus(copy.needPhoto);
      return;
    }
    void save(
      {
        profile: { name, pronoun, look, shopNotes },
        ...(photo
          ? { photo: { contentType: photo.contentType, contentBase64: photo.contentBase64 } }
          : {})
      },
      copy.saved
    );
  }

  if (settings === null) return status ? <p className="shell-note">{status}</p> : null;

  const photoSrc = photo?.preview ?? (settings.photoUrl ? apiUrl(settings.photoUrl) : null);

  return (
    <form className="record-form" onSubmit={submit}>
      <div className="section-heading">
        <p className="eyebrow">{copy.eyebrow}</p>
        <h3>{copy.title}</h3>
      </div>
      <p className="shell-note">
        {copy.intro}
        {settings.platformEnabled ? "" : copy.notOn}
      </p>
      <label>
        {copy.name}
        <input
          value={name}
          maxLength={liveHostLimits.nameMaxChars}
          onChange={(event) => setName(event.target.value)}
          required
        />
      </label>
      <label>
        {copy.pronoun}
        <select
          value={pronoun}
          onChange={(event) => setPronoun(event.target.value as LiveHostPronoun)}
        >
          <option value="she">{copy.she}</option>
          <option value="he">{copy.he}</option>
          <option value="they">{copy.they}</option>
        </select>
      </label>
      <label>
        {copy.photo}
        <input type="file" accept={liveHostPhotoContentTypes.join(",")} onChange={choosePhoto} />
      </label>
      {photoSrc ? (
        <img className="live-host-photo-preview" src={photoSrc} alt={copy.photoAlt} />
      ) : null}
      <label>
        {copy.look}
        <textarea
          value={look}
          maxLength={liveHostLimits.lookMaxChars}
          onChange={(event) => setLook(event.target.value)}
          placeholder={copy.lookExample}
          required
        />
        <SayItButton
          label={copy.sayItLabel(copy.look)}
          lang={speech}
          title={copy.sayIt}
          onText={(text) =>
            setLook((current) => append(current, text, liveHostLimits.lookMaxChars))
          }
        />
      </label>
      <label>
        {copy.notes}
        <textarea
          value={shopNotes}
          maxLength={liveHostLimits.shopNotesMaxChars}
          onChange={(event) => setShopNotes(event.target.value)}
          placeholder={copy.notesExample}
        />
        <SayItButton
          label={copy.sayItLabel(copy.notes)}
          lang={speech}
          title={copy.sayIt}
          onText={(text) =>
            setShopNotes((current) => append(current, text, liveHostLimits.shopNotesMaxChars))
          }
        />
      </label>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        {copy.consent}
      </label>
      <div className="storefront-share-actions">
        <button type="submit" disabled={saving}>
          {saving ? copy.saving : copy.save}
        </button>
        {settings.profile ? (
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => void save({ profile: null }, copy.removed)}
          >
            {copy.remove}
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
