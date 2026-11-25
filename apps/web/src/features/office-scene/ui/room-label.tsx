"use client";

import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { roomLabelText } from "../domain/room-label";

/** Hauteur de l'étiquette dans la scène (unités ≈ m) ; la largeur suit le texte. */
const LABEL_HEIGHT = 1.1;
/** Résolution de la texture : pixels par unité de hauteur. */
const PIXELS_PER_UNIT = 80;
const FONT_PX = 0.55 * PIXELS_PER_UNIT;
const PADDING_PX = 0.45 * PIXELS_PER_UNIT;
const FONT = `600 ${FONT_PX}px system-ui, -apple-system, "Segoe UI", sans-serif`;

interface LabelTexture {
  texture: CanvasTexture;
  /** Largeur / hauteur. */
  aspect: number;
}

/** Dessine la pastille du nom dans un canvas 2D (aucune police ni image à charger). */
function drawLabel(text: string, focused: boolean): LabelTexture {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = FONT;
  const height = Math.round(LABEL_HEIGHT * PIXELS_PER_UNIT);
  canvas.width = Math.ceil(context.measureText(text).width + 2 * PADDING_PX);
  canvas.height = height;
  // Le redimensionnement du canvas réinitialise le contexte.
  context.font = FONT;
  context.fillStyle = focused ? "#18181b" : "rgba(255,255,255,0.94)";
  context.beginPath();
  context.roundRect(0, 0, canvas.width, height, height / 2);
  context.fill();
  context.fillStyle = focused ? "#ffffff" : "#27272a";
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillText(text, canvas.width / 2, height / 2 + 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, aspect: canvas.width / height };
}

/**
 * Nom du bureau, en pastille toujours tournée vers la caméra, au-dessus du mur du fond. Texte
 * brut dessiné sur un canvas : jamais interprété comme du HTML.
 */
export function RoomLabel({
  name,
  focused,
  position,
}: {
  name: string;
  focused: boolean;
  position: [number, number, number];
}) {
  const label = useMemo(() => drawLabel(roomLabelText(name), focused), [name, focused]);
  useEffect(() => () => label.texture.dispose(), [label]);
  return (
    <sprite
      position={position}
      scale={[label.aspect * LABEL_HEIGHT, LABEL_HEIGHT, 1]}
      renderOrder={10}
    >
      <spriteMaterial map={label.texture} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}
