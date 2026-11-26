"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace, type Sprite, type SpriteMaterial } from "three";
import { actionLabelVisible, roomLabelHeight } from "../domain/room-label";

/** Hauteur de la pastille dans la texture (pixels) ; la largeur suit le texte. */
const TEXTURE_HEIGHT_PX = 88;
const FONT_PX = 0.5 * TEXTURE_HEIGHT_PX;
const PADDING_PX = 0.45 * TEXTURE_HEIGHT_PX;
const FONT = `600 ${FONT_PX}px system-ui, -apple-system, "Segoe UI", sans-serif`;

interface LabelTexture {
  texture: CanvasTexture;
  /** Largeur / hauteur. */
  aspect: number;
}

/** Apparence de la pastille : normale, de la pièce ciblée, ou bouton d'action (emplacement libre). */
export type LabelStyle = "normal" | "focused" | "action";

/** Taille relative et ordre de dessin : le bouton d'un emplacement libre est plus petit et passe sous les noms. */
const SCALES: Record<LabelStyle, number> = { normal: 1, focused: 1, action: 0.8 };
const RENDER_ORDER: Record<LabelStyle, number> = { normal: 10, focused: 11, action: 9 };

const STYLES: Record<LabelStyle, { fill: string; text: string }> = {
  normal: { fill: "rgba(255,255,255,0.94)", text: "#27272a" },
  focused: { fill: "#18181b", text: "#ffffff" },
  action: { fill: "#4F46E5", text: "#ffffff" },
};

/** Dessine la pastille dans un canvas 2D (aucune police ni image à charger) ; `null` sans contexte 2D. */
function drawLabel(text: string, style: LabelStyle): LabelTexture | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.font = FONT;
  const height = TEXTURE_HEIGHT_PX;
  canvas.width = Math.ceil(context.measureText(text).width + 2 * PADDING_PX);
  canvas.height = height;
  // Le redimensionnement du canvas réinitialise le contexte.
  context.font = FONT;
  context.fillStyle = STYLES[style].fill;
  context.beginPath();
  context.roundRect(0, 0, canvas.width, height, height / 2);
  context.fill();
  context.fillStyle = STYLES[style].text;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillText(text, canvas.width / 2, height / 2 + 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, aspect: canvas.width / height };
}

/**
 * Étiquette en pastille toujours tournée vers la caméra (nom et postes d'une pièce, ou « Nouvelle
 * pièce ici » d'un emplacement libre), son bas à `position`, sans test de profondeur : jamais masquée
 * par un mur ou un meuble. Sa taille à l'écran
 * est constante : la caméra est orthographique, la hauteur dans la scène suit donc le zoom. Texte
 * brut dessiné sur un canvas : jamais interprété comme du HTML. La texture est créée et libérée
 * dans un même effet ; sans contexte 2D, la pastille reste invisible.
 */
export function RoomLabel({
  text,
  style = "normal",
  position,
}: {
  /** Texte déjà composé (et coupé) par le domaine : dessiné tel quel. */
  text: string;
  style?: LabelStyle;
  position: [number, number, number];
}) {
  const invalidate = useThree((state) => state.invalidate);
  const sprite = useRef<Sprite>(null);
  const material = useRef<SpriteMaterial>(null);
  const aspect = useRef(1);
  const drawn = useRef(false);

  useEffect(() => {
    const target = sprite.current;
    const spriteMaterial = material.current;
    if (!target || !spriteMaterial) return;
    const label = drawLabel(text, style);
    if (!label) return;
    aspect.current = label.aspect;
    spriteMaterial.map = label.texture;
    spriteMaterial.needsUpdate = true;
    drawn.current = true;
    target.visible = true;
    invalidate();
    return () => {
      drawn.current = false;
      target.visible = false;
      spriteMaterial.map = null;
      label.texture.dispose();
    };
  }, [text, style, invalidate]);

  const scale = SCALES[style];
  useFrame(({ camera }) => {
    const height = roomLabelHeight(camera.zoom) * scale;
    const target = sprite.current;
    if (!target) return;
    target.scale.set(aspect.current * height, height, 1);
    // Un bouton d'action trop petit à l'écran est masqué (voir `actionLabelVisible`).
    if (drawn.current) target.visible = style !== "action" || actionLabelVisible(camera.zoom);
  });

  return (
    <sprite
      ref={sprite}
      position={position}
      center={[0.5, 0]}
      renderOrder={RENDER_ORDER[style]}
      visible={false}
    >
      <spriteMaterial ref={material} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}
