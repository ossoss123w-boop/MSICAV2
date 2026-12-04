import { EQ_BAND_LABELS, EQ_MAX_DB, EQ_PRESETS, computeHeadroomDb, matchPresetName } from "@/lib/audio-eq";
import { BRAND } from "@/lib/brand";
import { usePrefs } from "@/lib/prefs";
import { PLAYER_THEMES } from "@/lib/themes";

export function SettingsView() {
  const playerTheme = usePrefs((state) => state.playerTheme);
  const setPlayerTheme = usePrefs((state) => state.setPlayerTheme);
  const colorMode = usePrefs((state) => state.colorMode);
  const toggleColorMode = usePrefs((state) => state.toggleColorMode);
  const kawarpSpeed = usePrefs((state) => state.kawarpSpeed);
  const setKawarpSpeed = usePrefs((state) => state.setKawarpSpeed);
  const kawarpBrightness = usePrefs((state) => state.kawarpBrightness);
  const setKawarpBrightness = usePrefs((state) => state.setKawarpBrightness);

  const customBrandName = usePrefs((state) => state.customBrandName);
  const setCustomBrandName = usePrefs((state) => state.setCustomBrandName);
  const preferSoundCloudBg = usePrefs((state) => state.preferSoundCloudBg);
  const setPreferSoundCloudBg = usePrefs((state) => state.setPreferSoundCloudBg);
  const motion = usePrefs((state) => state.motion);
  const setMotion = usePrefs((state) => state.setMotion);
  const blur = usePrefs((state) => state.blur);
  const setBlur = usePrefs((state) => state.setBlur);

  const eqEnabled = usePrefs((state) => state.eqEnabled);
  const setEqEnabled = usePrefs((state) => state.setEqEnabled);
  const eqGains = usePrefs((state) => state.eqGains);
  const setEqBand = usePrefs((state) => state.setEqBand);
  const setEqGains = usePrefs((state) => state.setEqGains);
  const eqPreventClipping = usePrefs((state) => state.eqPreventClipping);
  const setEqPreventClipping = usePrefs((state) => state.setEqPreventClipping);

  const activePreset = matchPresetName(eqGains);
  const headroomDb = eqEnabled && eqPreventClipping ? computeHeadroomDb(eqGains) : 0;

  return (
    <div>
      <h2>Ajustes</h2>
      <p className="note">Personaliza temas de reproductor, fondo reactivo Kawarp, marca y ecualizador de 10 bandas.</p>

      <div className="settings-grid">
        <section className="settings-card glass">
          <h3>Temas visuales del reproductor</h3>
          <p className="note">Elige entre los 6 estilos inspirados en ytm-rs y Better Lyrics.</p>
          <div className="theme-grid">
            {PLAYER_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                className={playerTheme === theme.id ? "theme-card is-selected" : "theme-card"}
                onClick={() => setPlayerTheme(theme.id)}
              >
                <div className="theme-preview" style={{ background: theme.previewGlow }}>
                  <strong>{theme.name}</strong>
                  <span className="theme-preview-dot" style={{ background: theme.accent }} />
                </div>
                <span className="note" style={{ margin: 0 }}>
                  {theme.blurb}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="settings-card glass">
          <h3>Ecualizador de 10 bandas ({activePreset})</h3>
          <p className="note">
            Procesamiento Web Audio en tiempo real con limitador anti-saturación ({headroomDb.toFixed(1)} dB de reserva).
          </p>

          <div className="setting-row">
            <div>
              <strong>Activar ecualizador</strong>
              <p className="note" style={{ margin: 0 }}>
                Aplica curvas de frecuencia sobre la reproducción nativa.
              </p>
            </div>
            <button
              type="button"
              className={eqEnabled ? "toggle-btn is-on" : "toggle-btn"}
              onClick={() => setEqEnabled(!eqEnabled)}
            >
              {eqEnabled ? "Activado" : "Desactivado"}
            </button>
          </div>

          <div className="setting-row">
            <div>
              <strong>Evitar saturación (Headroom)</strong>
              <p className="note" style={{ margin: 0 }}>
                Reduce ganancia previa y activa compresor limitador al subir bandas.
              </p>
            </div>
            <button
              type="button"
              className={eqPreventClipping ? "toggle-btn is-on" : "toggle-btn"}
              onClick={() => setEqPreventClipping(!eqPreventClipping)}
            >
              {eqPreventClipping ? "Activo" : "Inactivo"}
            </button>
          </div>

          <div className="eq-presets">
            {EQ_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={activePreset === preset.name ? "chip-pill is-selected" : "chip-pill"}
                onClick={() => {
                  setEqGains(preset.gains);
                  if (!eqEnabled) setEqEnabled(true);
                }}
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="eq-bands">
            {EQ_BAND_LABELS.map((label, idx) => {
              const val = eqGains[idx] ?? 0;
              return (
                <div className="eq-band-col" key={label}>
                  <span className="eq-band-db">{val > 0 ? `+${val}` : val}dB</span>
                  <div className="eq-slider-wrap">
                    <input
                      className="eq-slider"
                      type="range"
                      min={-EQ_MAX_DB}
                      max={EQ_MAX_DB}
                      step={0.5}
                      value={val}
                      aria-label={`Banda ${label} Hz`}
                      onChange={(event) => {
                        setEqBand(idx, Number(event.target.value));
                        if (!eqEnabled) setEqEnabled(true);
                      }}
                    />
                  </div>
                  <span className="eq-band-hz">{label}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="settings-card glass">
          <h3>Apariencia, fondo Kawarp y reproducción móvil</h3>

          <div className="setting-row">
            <div>
              <strong>Modo de color</strong>
              <p className="note" style={{ margin: 0 }}>
                Alterna entre oscuro y claro en toda la interfaz.
              </p>
            </div>
            <button type="button" className="toggle-btn is-on" onClick={toggleColorMode}>
              {colorMode === "dark" ? "Modo Oscuro" : "Modo Claro"}
            </button>
          </div>

          <div className="setting-row">
            <div>
              <strong>Priorizar SoundCloud en segundo plano</strong>
              <p className="note" style={{ margin: 0 }}>
                Empareja pistas de YouTube Music con audio directo para que no se paren al salir del navegador.
              </p>
            </div>
            <button
              type="button"
              className={preferSoundCloudBg ? "toggle-btn is-on" : "toggle-btn"}
              onClick={() => setPreferSoundCloudBg(!preferSoundCloudBg)}
            >
              {preferSoundCloudBg ? "Prioritario" : "Desactivado"}
            </button>
          </div>

          <div className="setting-row">
            <div>
              <strong>Nombre de marca en cabecera</strong>
              <p className="note" style={{ margin: 0 }}>
                Personaliza el texto junto al icono principal.
              </p>
            </div>
            <input
              className="jam-input"
              style={{ maxWidth: 210 }}
              value={customBrandName}
              placeholder={BRAND.name}
              maxLength={28}
              aria-label="Nombre de marca"
              onChange={(event) => setCustomBrandName(event.target.value)}
            />
          </div>

          <div className="setting-row">
            <div>
              <strong>Velocidad del fondo Kawarp ({kawarpSpeed.toFixed(2)}x)</strong>
            </div>
            <input
              type="range"
              min={0.25}
              max={2}
              step={0.05}
              value={kawarpSpeed}
              aria-label="Velocidad Kawarp"
              onChange={(event) => setKawarpSpeed(Number(event.target.value))}
            />
          </div>

          <div className="setting-row">
            <div>
              <strong>Brillo del fondo Kawarp ({Math.round(kawarpBrightness * 100)}%)</strong>
            </div>
            <input
              type="range"
              min={0.35}
              max={1.25}
              step={0.05}
              value={kawarpBrightness}
              aria-label="Brillo Kawarp"
              onChange={(event) => setKawarpBrightness(Number(event.target.value))}
            />
          </div>

          <div className="setting-row">
            <div>
              <strong>Animaciones y desenfoque glass</strong>
            </div>
            <div className="row-actions">
              <button type="button" className={motion ? "toggle-btn is-on" : "toggle-btn"} onClick={() => setMotion(!motion)}>
                Movimiento: {motion ? "Sí" : "No"}
              </button>
              <button type="button" className={blur ? "toggle-btn is-on" : "toggle-btn"} onClick={() => setBlur(!blur)}>
                Glass: {blur ? "Sí" : "No"}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
