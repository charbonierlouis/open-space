"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { Mesh, Sprite } from "three";
import { MIN_HIT_PX, PICTO_SIZE_PX } from "../domain/agent-bubble";
import {
  drawPastille,
  loadPastilleAssets,
  type PastilleAssets,
  type PastilleSpec,
  type PastilleTexture,
} from "./pastille-texture";
import { createRefCache } from "./ref-cache";
import { setSpriteShown } from "./sprite-interaction";

let loaded: PastilleAssets | null = null;

/**
 * Une texture par pastille différente, partagée : tous les pictos d'un même état (et tous les badges de
 * même nombre) n'en font qu'une. Libérée quand plus aucune pastille ne l'utilise.
 */
const textures = createRefCache<string, PastilleTexture | null>(
  // La clé est la description complète du dessin.
  (key) => (loaded ? drawPastille(JSON.parse(key) as PastilleSpec, loaded) : null),
  (pastille) => {
    pastille?.material.dispose();
    pastille?.texture.dispose();
  },
);

/**
 * Pastille toujours tournée vers la caméra, son bas à `position`, à taille constante à l'écran, avec
 * une zone cliquable d'au moins 44 px. `priority` : la plus urgente (petit rang) se dessine devant.
 */
export function AgentPastille({
  spec,
  priority,
  position,
}: {
  spec: PastilleSpec;
  priority: number;
  position: [number, number, number];
}) {
  const invalidate = useThree((state) => state.invalidate);
  const sprite = useRef<Sprite>(null);
  const hit = useRef<Mesh>(null);
  const size = useRef({ width: PICTO_SIZE_PX, height: PICTO_SIZE_PX });
  const swapped = useRef(false);
  const [ready, setReady] = useState(loaded !== null);
  const key = JSON.stringify(spec);

  useEffect(() => {
    if (ready) return;
    let alive = true;
    void loadPastilleAssets().then((assets) => {
      loaded = assets;
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [ready]);

  useLayoutEffect(() => {
    if (sprite.current) setSpriteShown(sprite.current, false);
  }, []);

  useEffect(() => {
    const target = sprite.current;
    if (!target || !ready) return;
    const pastille = textures.acquire(key);
    if (!pastille) {
      textures.release(key);
      return;
    }
    // Le matériau par défaut du sprite cède la place au matériau partagé.
    if (!swapped.current) {
      swapped.current = true;
      target.material.dispose();
    }
    target.material = pastille.material;
    size.current = pastille;
    setSpriteShown(target, true);
    invalidate();
    return () => {
      setSpriteShown(target, false);
      textures.release(key);
    };
  }, [key, ready, invalidate]);

  useFrame(({ camera }) => {
    const unit = 1 / Math.max(camera.zoom, 1e-3);
    sprite.current?.scale.set(size.current.width * unit, size.current.height * unit, 1);
    const zone = hit.current;
    if (!zone) return;
    zone.scale.setScalar((Math.max(MIN_HIT_PX, size.current.height) / 2) * unit);
    zone.position.y = position[1] + (size.current.height / 2) * unit;
  });

  return (
    <>
      <mesh ref={hit} visible={false} position={position}>
        <sphereGeometry args={[1, 8, 6]} />
      </mesh>
      <sprite
        ref={sprite}
        position={position}
        center={[0.5, 0]}
        renderOrder={(spec.lines ? 30 : 20) - priority}
      />
    </>
  );
}
