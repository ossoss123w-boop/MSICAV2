import { useState } from "react";
import { Check, Copy, LogOut, Radio, Users } from "lucide-react";
import { artwork, handleArtworkError } from "@/lib/media";
import { joinJamSession, leaveJamSession, playIndex, startJamSession } from "@/lib/playback";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";

export function JamView() {
  const jam = usePlayer((state) => state.jam);
  const jamName = usePrefs((state) => state.jamName);
  const setJamName = usePrefs((state) => state.setJamName);

  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (jam) {
    return (
      <div>
        <h2>Jams en grupo</h2>
        <p className="note">
          {jam.isHost
            ? "Eres el anfitrión: tus cambios de pista, pausa y avance se sincronizan con todos."
            : `Conectado a la sala de ${jam.room.hostName}.`}
        </p>

        <div className="jam-grid">
          <section className="jam-card glass">
            <div className="jam-code-box">
              <div>
                <span className="note" style={{ display: "block", margin: 0 }}>
                  Código de sala
                </span>
                <span className="jam-code">{jam.room.code}</span>
              </div>
              <button
                type="button"
                className="solid-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(jam.room.code);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "Copiado" : "Copiar"}
              </button>
            </div>

            <div>
              <strong>
                <Users size={15} style={{ display: "inline", marginRight: 6 }} />
                Oyentes ({jam.room.members.length})
              </strong>
              <ul className="track-list" style={{ marginTop: 8 }}>
                {jam.room.members.map((member) => (
                  <li key={member.id} className="track-line glass">
                    <span>{member.name}</span>
                    {member.id === jam.room.hostId ? <span className="src-pill is-sc">Anfitrión</span> : null}
                  </li>
                ))}
              </ul>
            </div>

            <button type="button" className="text-btn" onClick={() => void leaveJamSession()}>
              <LogOut size={15} style={{ display: "inline", marginRight: 6 }} />
              {jam.isHost ? "Cerrar sala Jam" : "Salir de la Jam"}
            </button>
          </section>

          <section className="jam-card glass">
            <h3>Cola compartida ({jam.room.queue.length})</h3>
            {jam.room.queue.length === 0 ? (
              <p className="note">Pon cualquier canción desde Inicio o Buscar para empezar a escuchar juntos.</p>
            ) : (
              <ul className="track-list">
                {jam.room.queue.map((track, idx) => (
                  <li key={`${track.id}-${idx}`}>
                    <div className="track-line glass">
                      <button
                        type="button"
                        className="result-row"
                        disabled={!jam.isHost}
                        onClick={() => void playIndex(idx)}
                      >
                        <img src={artwork(track)} alt="" onError={handleArtworkError(track)} />
                        <span>
                          <span className="result-title clamp-2">{track.title}</span>
                          <span className="result-artist">
                            {track.artist} {idx === jam.room.index ? "· Activa" : ""}
                          </span>
                        </span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2>Jams en grupo</h2>
      <p className="note">Crea una sala en vivo o únete con un código de 6 letras para escuchar sincronizados.</p>

      <div className="jam-grid">
        <section className="jam-card glass">
          <h3>Tu nombre</h3>
          <input
            className="jam-input"
            value={jamName}
            maxLength={24}
            placeholder="Tu nombre en la sala"
            onChange={(event) => setJamName(event.target.value)}
          />
          <button
            type="button"
            className="solid-btn"
            disabled={busy}
            onClick={() => {
              setError(null);
              setBusy(true);
              void startJamSession(jamName)
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "No se pudo crear la Jam."))
                .finally(() => setBusy(false));
            }}
          >
            <Radio size={16} />
            Empezar Jam
          </button>
        </section>

        <section className="jam-card glass">
          <h3>Unirse a una sala</h3>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              setBusy(true);
              void joinJamSession(codeInput, jamName)
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Sala no encontrada."))
                .finally(() => setBusy(false));
            }}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <input
              className="jam-input"
              value={codeInput}
              maxLength={8}
              placeholder="Código (ej. A4K9MZ)"
              aria-label="Código de sala Jam"
              onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
            />
            <button type="submit" className="solid-btn" disabled={busy || codeInput.trim().length < 4}>
              Unirse a la Jam
            </button>
          </form>
        </section>
      </div>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
