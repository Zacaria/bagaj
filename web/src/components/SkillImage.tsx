import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { api, imageUrl, message } from "@/lib/api";
import { squareImage } from "@/lib/image";

export function SkillAvatar({
  name,
  image,
  alt = "",
  className = "",
}: {
  name: string;
  image: number | null;
  alt?: string;
  className?: string;
}) {
  return (
    <Avatar key={`${name}-${image}`} name={name} image={image} alt={alt} className={className} />
  );
}
function Avatar({
  name,
  image,
  alt,
  className,
}: {
  name: string;
  image: number | null;
  alt: string;
  className: string;
}) {
  const [loaded, setLoaded] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <span
      className={`skill-avatar ${className} ${image !== null && !loaded && !failed ? "skeleton" : ""}`}
    >
      {image !== null && !failed ? (
        <img
          src={imageUrl(name, image)}
          alt={alt}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
      )}
    </span>
  );
}
export function SkillImageHeading({
  name,
  image,
  onChange,
  children,
}: {
  name: string;
  image: number | null;
  onChange: (image: number | null) => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [notice, setNotice] = useState<"saved" | "removed" | "restored" | null>(null);
  const [undo, setUndo] = useState<Blob | null>(null);
  const input = useRef<HTMLInputElement>(null),
    root = useRef<HTMLDivElement>(null),
    active = useRef(true),
    working = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const focusAdd = () => root.current?.querySelector<HTMLButtonElement>(".image-add")?.focus();
  async function run(action: "save" | "remove" | "undo", file?: File) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    if (!undo) setNotice(null);
    try {
      if (action === "remove") {
        if (image === null) return;
        const response = await fetch(imageUrl(name, image), { credentials: "include" });
        if (!response.ok) throw new Error("Could not retrieve the image. Nothing was removed.");
        const blob = await response.blob();
        if (!active.current) return;
        await api.removeImage(name);
        if (!active.current) return;
        if (
          root.current?.contains(document.activeElement) &&
          document.activeElement?.textContent === "Remove image"
        )
          focusAdd();
        setUndo(blob);
        onChange(null);
        setNotice("removed");
      } else {
        const blob = action === "undo" ? undo : file ? await squareImage(file) : null;
        if (!blob || !active.current) return;
        const result = await api.saveImage(name, blob);
        if (!active.current) return;
        if (action === "undo" && document.activeElement?.textContent === "Undo") focusAdd();
        onChange(result.image);
        setUndo(null);
        setNotice(action === "undo" ? "restored" : "saved");
      }
    } catch (e) {
      if (active.current)
        setError(
          e instanceof TypeError
            ? "Bagaj could not be reached. Check your connection and try again."
            : message(e),
        );
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  return (
    <div className="image-heading" ref={root}>
      <div className={`image-avatar-wrap ${busy ? "skeleton" : ""}`} aria-busy={busy}>
        {!busy && <SkillAvatar name={name} image={image} alt={`Image of ${name}`} />}
      </div>
      <div className="image-heading-text">
        {children}
        <div className="image-actions">
          <Button
            className="image-add"
            variant="secondary"
            onClick={() => {
              if (!working.current) input.current?.click();
            }}
          >
            {image === null ? "Add image" : "Replace image"}
          </Button>
          <input
            ref={input}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void run("save", file);
            }}
          />
          {image !== null && (
            <Button variant="ghost" onClick={() => void run("remove")}>
              Remove image
            </Button>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <div className="saved state-status" role="status">
            <Check size={16} />{" "}
            {notice === "saved"
              ? "Image saved"
              : notice === "removed"
                ? "Image removed"
                : "Image restored"}
            {notice === "removed" && undo && (
              <Button variant="ghost" onClick={() => void run("undo")}>
                Undo
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
