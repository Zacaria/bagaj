export function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error.split(/(https?:\/\/\S+)/).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: Repeated links are stateless text fragments.
          <a key={i} href={part} target="_blank" rel="noreferrer">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  ) : null;
}
