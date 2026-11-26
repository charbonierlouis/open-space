import { describe, expect, it } from "vitest";
import { OrthographicCamera, Raycaster, Sprite, SpriteMaterial, Vector2 } from "three";
import { setSpriteShown } from "./sprite-interaction";

/** Rayon du centre de l'écran vers un sprite placé devant la caméra. */
function hits(sprite: Sprite): number {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  sprite.updateMatrixWorld();
  const raycaster = new Raycaster();
  raycaster.setFromCamera(new Vector2(0, 0), camera);
  return raycaster.intersectObject(sprite, false).length;
}

describe("setSpriteShown (un bouton masqué ne vole pas les clics)", () => {
  it("affiché : le rayon touche le sprite", () => {
    const sprite = new Sprite(new SpriteMaterial());
    setSpriteShown(sprite, true);
    expect(sprite.visible).toBe(true);
    expect(hits(sprite)).toBe(1);
  });

  it("masqué : invisible et aucun impact (three ignore `visible` au lancer de rayon)", () => {
    const sprite = new Sprite(new SpriteMaterial());
    setSpriteShown(sprite, false);
    expect(sprite.visible).toBe(false);
    expect(hits(sprite)).toBe(0);
  });

  it("réaffiché : redevient cliquable", () => {
    const sprite = new Sprite(new SpriteMaterial());
    setSpriteShown(sprite, false);
    setSpriteShown(sprite, true);
    expect(hits(sprite)).toBe(1);
    setSpriteShown(sprite, false);
    expect(hits(sprite)).toBe(0);
  });
});
