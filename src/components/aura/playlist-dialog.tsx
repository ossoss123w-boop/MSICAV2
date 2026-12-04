import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, X } from "lucide-react";
import { clonePlaylistApi } from "@/lib/api";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";

export function NewPlaylistButton({
  className = "plus-btn",
  label,
}: {
  className?: string;
  label?: string;
}) {
  const createPlaylist = usePrefs((state) => state.createPlaylist);
  const importPlaylist = usePrefs((state) => state.importPlaylist);
  const setView = usePlayer((state) => state.setView);
  const setFocus = usePlayer((state) => state.setLibraryFocus);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function openPlaylist(id: string) {
    setOpen(false);
    setFocus(id);
    setView("playlist");
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setNote(null);
          setBusy(false);
        }
      }}
    >
      <Dialog.Trigger className={className} type="button" aria-label={label ?? "Nueva playlist"}>
        <Plus size={17} />
        {label ? <span>{label}</span> : null}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content glass" aria-describedby="playlist-ayuda">
          <div className="dialog-head">
            <div>
              <Dialog.Title asChild>
                <h2>Nueva o clonar playlist</h2>
              </Dialog.Title>
              <Dialog.Description id="playlist-ayuda" className="note">
                Crea una playlist vacía o pega un enlace para copiarla entera con audio prioritario de SoundCloud 2º plano.
              </Dialog.Description>
            </div>
            <Dialog.Close className="icon-btn" aria-label="Cerrar">
              <X />
            </Dialog.Close>
          </div>

          <form
            className="create-row"
            onSubmit={(event) => {
              event.preventDefault();
              const id = createPlaylist(name);
              if (!id) {
                setError("Escribe un nombre para la playlist.");
                return;
              }
              setName("");
              setError(null);
              openPlaylist(id);
            }}
          >
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nombre de tu nueva playlist"
              aria-label="Nombre de la playlist"
              maxLength={40}
            />
            <button type="submit" className="solid-btn">
              Crear
            </button>
          </form>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!url.trim()) {
                setError("Pega un enlace de playlist o álbum.");
                return;
              }
              setError(null);
              setNote(null);
              setBusy(true);
              void clonePlaylistApi(url)
                .then((result) => {
                  const id = importPlaylist(result.name, result.tracks);
                  if (!id) {
                    setError("No se pudo guardar la playlist clonada.");
                    return;
                  }
                  setUrl("");
                  setNote(
                    `Clonada desde ${result.sourcePlatform}: ${result.tracks.length} de ${result.requested} canciones (${result.soundcloudCount} en SoundCloud 2º plano).`,
                  );
                  openPlaylist(id);
                })
                .catch((reason: unknown) => {
                  setError(reason instanceof Error ? reason.message : "No se pudo clonar esa playlist.");
                })
                .finally(() => setBusy(false));
            }}
          >
            <label className="field-label" htmlFor="clone-playlist-url">
              Clonar playlist entera desde enlace
            </label>
            <p className="platform-hints">
              Compatible con Spotify · YouTube / YT Music · SoundCloud · Deezer · Apple Music
            </p>
            <div className="url-row">
              <input
                id="clone-playlist-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://open.spotify.com/... · youtube.com/... · deezer.com/..."
                inputMode="url"
                aria-label="Enlace de playlist para clonar"
              />
              <button type="submit" className="solid-btn" disabled={busy}>
                {busy ? "Clonando…" : "Clonar entera"}
              </button>
            </div>
          </form>

          {busy ? (
            <p className="note">Clonando todas las canciones y buscando versiones SoundCloud 2º plano…</p>
          ) : null}
          {note ? <p className="note">{note}</p> : null}
          {error ? <p className="form-error">{error}</p> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
