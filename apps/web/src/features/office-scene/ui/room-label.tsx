"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, SRGBColorSpace, SpriteMaterial, type Sprite } from "three";
import {
  ACTION_COMPACT_DIAMETER_PX,
  ACTION_LABEL_SCALE,
  LABEL_SCREEN_HEIGHT_PX,
  roomLabelHeight,
} from "../domain/room-label";
import type { BubbleTone } from "../domain/agent-bubble";
import { createRefCache } from "./ref-cache";
import { setSpriteShown } from "./sprite-interaction";

/** Hauteur de la pastille dans la texture (pixels) ; la largeur suit le texte. */
const TEXTURE_HEIGHT_PX = 88;
const FONT_PX = 0.5 * TEXTURE_HEIGHT_PX;
const PADDING_PX = 0.45 * TEXTURE_HEIGHT_PX;
const FONT = `600 ${FONT_PX}px system-ui, -apple-system, "Segoe UI", sans-serif`;

interface LabelTexture {
  texture: CanvasTexture;
  /** Matériau partagé par toutes les étiquettes de même texte et de même style. */
  material: SpriteMaterial;
  /** Largeur / hauteur. */
  aspect: number;
}

/**
 * Apparence de la pastille : normale, de la pièce ciblée, ou bouton d'action d'un emplacement libre
 * (texte complet, ou pastille ronde « + » compacte).
 */
export type LabelStyle = "normal" | "focused" | "action" | "action-compact" | "chat" | BubbleStyle;

/**
 * Bulle d'une discussion d'ambiance (#249) : ovale en pointillés, gris neutre, des icônes et jamais de
 * texte. Forme et trait la distinguent des vraies bulles d'activité sans dépendre de la couleur.
 */
const CHAT_ASPECT = 1.7;
const CHAT_OUTLINE = "#6b7280";

/**
 * Bulle d'activité d'un agent (#8) : `bubble-<ton>` avec son texte, `bubble-icon-<ton>` réduite à son
 * picto (pastille ronde). Le ton (neutre, attention, erreur, succès) en fixe la couleur.
 */
export type BubbleStyle = `bubble-${BubbleTone}` | `bubble-icon-${BubbleTone}`;

const BUBBLE_TONES: Record<BubbleTone, { fill: string; text: string }> = {
  neutral: { fill: "rgba(255,255,255,0.96)", text: "#27272a" },
  attention: { fill: "#f59e0b", text: "#1f1300" },
  error: { fill: "#dc2626", text: "#ffffff" },
  success: { fill: "#16a34a", text: "#ffffff" },
};
const TONES = Object.keys(BUBBLE_TONES) as BubbleTone[];

/** Le style est une pastille ronde réduite à un glyphe (le « + » d'un emplacement libre, un picto d'agent). */
const isCompact = (style: LabelStyle): boolean =>
  style === "action-compact" || style.startsWith("bubble-icon-");

/** Taille relative et ordre de dessin : les boutons des emplacements libres passent sous les noms. */
const COMPACT_SCALE = ACTION_COMPACT_DIAMETER_PX / LABEL_SCREEN_HEIGHT_PX;
const SCALES = {
  normal: 1,
  focused: 1,
  action: ACTION_LABEL_SCALE,
  "action-compact": COMPACT_SCALE,
  chat: COMPACT_SCALE,
  ...Object.fromEntries(TONES.map((tone) => [`bubble-${tone}`, ACTION_LABEL_SCALE])),
  ...Object.fromEntries(TONES.map((tone) => [`bubble-icon-${tone}`, COMPACT_SCALE])),
} as Record<LabelStyle, number>;
const RENDER_ORDER = {
  normal: 10,
  focused: 11,
  action: 9,
  "action-compact": 9,
  // Sous toute bulle réelle : elle ne masque jamais un statut.
  chat: 8,
  ...Object.fromEntries(
    TONES.flatMap((tone) => [
      [`bubble-${tone}`, 9],
      [`bubble-icon-${tone}`, 9],
    ]),
  ),
} as Record<LabelStyle, number>;

const STYLES = {
  normal: { fill: "rgba(255,255,255,0.94)", text: "#27272a" },
  focused: { fill: "#18181b", text: "#ffffff" },
  action: { fill: "#4F46E5", text: "#ffffff" },
  "action-compact": { fill: "#4F46E5", text: "#ffffff" },
  chat: { fill: "rgba(243,244,246,0.95)", text: CHAT_OUTLINE },
  ...Object.fromEntries(TONES.map((tone) => [`bubble-${tone}`, BUBBLE_TONES[tone]])),
  ...Object.fromEntries(TONES.map((tone) => [`bubble-icon-${tone}`, BUBBLE_TONES[tone]])),
} as Record<LabelStyle, { fill: string; text: string }>;

/** Dessine la pastille dans un canvas 2D (aucune police ni image à charger) ; `null` sans contexte 2D. */
function drawLabel(text: string, style: LabelStyle): LabelTexture | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const compact = isCompact(style);
  // Pastille ronde « + » : un cercle, le glyphe plus grand que celui d'un texte.
  const font = compact ? `700 ${1.2 * FONT_PX}px system-ui, sans-serif` : FONT;
  context.font = font;
  const height = TEXTURE_HEIGHT_PX;
  canvas.width = compact
    ? height
    : style === "chat"
      ? CHAT_ASPECT * height
      : Math.ceil(context.measureText(text).width + 2 * PADDING_PX);
  canvas.height = height;
  // Le redimensionnement du canvas réinitialise le contexte.
  context.font = font;
  context.fillStyle = STYLES[style].fill;
  context.beginPath();
  if (style === "chat") {
    const inset = 5;
    const [rx, ry] = [canvas.width / 2, height / 2];
    context.ellipse(rx, ry, rx - inset, ry - inset, 0, 0, 2 * Math.PI);
    context.fill();
    context.setLineDash([12, 9]);
    context.lineWidth = 5;
    context.strokeStyle = CHAT_OUTLINE;
    context.stroke();
  } else {
    context.roundRect(0, 0, canvas.width, height, height / 2);
    context.fill();
  }
  context.fillStyle = STYLES[style].text;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillText(text, canvas.width / 2, height / 2 + 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  return { texture, material, aspect: canvas.width / height };
}

const SEPARATOR = "\u0000";

/**
 * Une texture et un matériau par couple (style, texte), partagés : vingt bulles « ⌨️ » ou dix pièces au
 * même nom ne dessinent ni ne téléversent qu'un seul canvas. Libérés quand plus aucune étiquette ne les
 * utilise. Chaque étiquette reste un sprite (un appel de dessin) : seul le coût mémoire est mutualisé.
 */
const labels = createRefCache<string, LabelTexture | null>(
  (key) => {
    const at = key.indexOf(SEPARATOR);
    return drawLabel(key.slice(at + 1), key.slice(0, at) as LabelStyle);
  },
  (label) => {
    label?.material.dispose();
    label?.texture.dispose();
  },
);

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
  const aspect = useRef(1);
  const swapped = useRef(false);

  // Masqué (et non cliquable) tant que la texture n'est pas dessinée : `visible` seul ne coupe pas le
  // lancer de rayon (voir `setSpriteShown`).
  useLayoutEffect(() => {
    if (sprite.current) setSpriteShown(sprite.current, false);
  }, []);

  useEffect(() => {
    const target = sprite.current;
    if (!target) return;
    const key = `${style}${SEPARATOR}${text}`;
    const label = labels.acquire(key);
    if (!label) {
      labels.release(key);
      return;
    }
    // Le matériau par défaut du sprite cède la place au matériau partagé.
    if (!swapped.current) {
      swapped.current = true;
      target.material.dispose();
    }
    target.material = label.material;
    aspect.current = label.aspect;
    setSpriteShown(target, true);
    invalidate();
    return () => {
      setSpriteShown(target, false);
      labels.release(key);
    };
  }, [text, style, invalidate]);

  const scale = SCALES[style];
  useFrame(({ camera }) => {
    const height = roomLabelHeight(camera.zoom) * scale;
    const target = sprite.current;
    if (!target) return;
    target.scale.set(aspect.current * height, height, 1);
  });

  return (
    <sprite ref={sprite} position={position} center={[0.5, 0]} renderOrder={RENDER_ORDER[style]} />
  );
}
