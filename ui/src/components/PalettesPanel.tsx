import React, { useEffect, useState } from "react";
import type { AppModel } from "../state/useApp";
import type { PaletteKind } from "../types";
import { Button, Section, Segmented } from "./controls";
import { IconRefresh } from "./Icons";

const KINDS: { value: PaletteKind; label: string }[] = [
  { value: "position", label: "Позиция" },
  { value: "colour", label: "Цвет" },
  { value: "beam", label: "Луч" },
];

export const PalettesPanel: React.FC<{ app: AppModel }> = ({ app }) => {
  const [kind, setKind] = useState<PaletteKind>("position");
  const { loadPalettes } = app;
  useEffect(() => {
    void loadPalettes(kind);
  }, [kind, loadPalettes]);
  return (
    <>
      <Section title="Яркость">
        <div className="levels">
          {[0, 25, 50, 75, 100].map((n) => (
            <button key={n} type="button" className={`level-key ${n >= 50 ? "is-bright" : ""}`} style={{ "--n": n / 100 } as React.CSSProperties} onClick={() => void app.dim(n)}>
              {n}
            </button>
          ))}
        </div>
      </Section>
      <Section
        title="Палитры"
        action={<Button tone="quiet" icon={<IconRefresh />} aria-label="Обновить палитры" onClick={() => void loadPalettes(kind)} />}
      >
        <Segmented wide label="Вид палитр" value={kind} onChange={setKind} options={KINDS} />
        {app.palettes.length === 0 ? (
          <p className="empty-note">Здесь появятся палитры с пульта. Если пусто, проверь связь с MagicQ.</p>
        ) : (
          <div className="group-grid">
            {app.palettes.map((p) => (
              <button key={p.id} type="button" className="group-tile" title={p.name} onClick={() => void app.usePalette(kind, p)}>
                <b>{p.id}</b>
                <span className="group-name">{p.name || "Без имени"}</span>
              </button>
            ))}
          </div>
        )}
      </Section>
    </>
  );
};
