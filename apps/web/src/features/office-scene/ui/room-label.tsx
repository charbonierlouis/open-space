"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace, type Sprite, type SpriteMaterial } from "three";
import { roomLabelHeight, roomLabelText } from "../domain/room-label";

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

/** Dessine la pastille du nom dans un canvas 2D (aucune police ni image à charger) ; `null` sans contexte 2D. */
function drawLabel(text: string, focused: boolean): LabelTexture | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.font = FONT;
  const height = TEXTURE_HEIGHT_PX;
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
 * Nom du bureau, en pastille toujours tournée vers la caméra, posée au-dessus du mur du fond (son
 * bas est à `position`, sans test de profondeur : jamais masquée par un mur). Sa taille à l'écran
 * est constante : la caméra est orthographique, la hauteur dans la scène suit donc le zoom. Texte
 * brut dessiné sur un canvas : jamais interprété comme du HTML. La texture est créée et libérée
 * dans un même effet ; sans contexte 2D, la pastille reste invisible.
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
  const invalidate = useThree((state) => state.invalidate);
  const sprite = useRef<Sprite>(null);
  const material = useRef<SpriteMaterial>(null);
  const aspect = useRef(1);
  const text = roomLabelText(name);

  useEffect(() => {
    const target = sprite.current;
    const spriteMaterial = material.current;
    if (!target || !spriteMaterial) return;
    const label = drawLabel(text, focused);
    if (!label) return;
    aspect.current = label.aspect;
    spriteMaterial.map = label.texture;
    spriteMaterial.needsUpdate = true;
    target.visible = true;
    invalidate();
    return () => {
      target.visible = false;
      spriteMaterial.map = null;
      label.texture.dispose();
    };
  }, [text, focused, invalidate]);

  useFrame(({ camera }) => {
    const height = roomLabelHeight(camera.zoom);
    sprite.current?.scale.set(aspect.current * height, height, 1);
  });

  return (
    <sprite ref={sprite} position={position} center={[0.5, 0]} renderOrder={10} visible={false}>
      <spriteMaterial ref={material} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}
