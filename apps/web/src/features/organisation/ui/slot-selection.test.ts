import { describe, expect, it } from "vitest";
import {
  PRESELECTION_TAKEN_NOTICE,
  latePreselection,
  preselectedSlot,
  resolveSlot,
  selectedSlot,
} from "./slot-selection";

const free = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
];

describe("resolveSlot : l'emplacement choisi reste toujours valide", () => {
  it("garde le choix s'il est libre", () => {
    expect(resolveSlot({ x: 1, y: 0 }, free)).toEqual({ x: 1, y: 0 });
  });

  it("propose le premier emplacement libre sans choix", () => {
    expect(resolveSlot(null, free)).toEqual({ x: 0, y: -1 });
  });

  it("abandonne un choix qui n'est plus libre (plan rafraîchi)", () => {
    expect(resolveSlot({ x: 9, y: 9 }, free)).toEqual({ x: 0, y: -1 });
  });

  it("n'a rien à proposer quand il n'y a aucun emplacement libre", () => {
    expect(resolveSlot({ x: 1, y: 0 }, [])).toBeNull();
  });
});

describe("selectedSlot : le plus proche d'un refus prime sur le choix", () => {
  it("garde le choix sans refus", () => {
    expect(selectedSlot({ chosen: { x: 1, y: 0 }, nearest: null, free })).toEqual({ x: 1, y: 0 });
  });

  it("prend l'emplacement le plus proche du refus quand il est libre", () => {
    expect(selectedSlot({ chosen: { x: 1, y: 0 }, nearest: { x: 0, y: -1 }, free })).toEqual({
      x: 0,
      y: -1,
    });
  });

  it("retombe sur le premier libre si ni le choix ni le plus proche ne le sont", () => {
    expect(selectedSlot({ chosen: { x: 9, y: 9 }, nearest: { x: 8, y: 8 }, free })).toEqual({
      x: 0,
      y: -1,
    });
  });
});

describe("preselectedSlot : l'emplacement présélectionné à l'ouverture", () => {
  const occupied = [{ x: 0, y: 0 }];
  const freeAround = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
  ];

  it("sans présélection : rien, sans message", () => {
    expect(preselectedSlot({ initial: null, occupied, free: freeAround, ready: true })).toEqual({
      slot: null,
      notice: null,
    });
  });

  it("garde la présélection tant qu'elle est libre", () => {
    expect(
      preselectedSlot({ initial: { x: 1, y: 0 }, occupied, free: freeAround, ready: true }),
    ).toEqual({ slot: { x: 1, y: 0 }, notice: null });
  });

  it("propose le plus proche libre, avec un message, quand elle a été prise", () => {
    const taken = [...occupied, { x: 1, y: 0 }];
    const result = preselectedSlot({
      initial: { x: 1, y: 0 },
      occupied: taken,
      free: [
        { x: 1, y: -1 },
        { x: 2, y: 0 },
        { x: 0, y: -1 },
      ],
      ready: true,
    });
    expect(result.slot).not.toBeNull();
    expect(result.notice).toBe(
      "L'emplacement choisi sur la scène n'est plus libre : l'emplacement libre le plus proche est sélectionné.",
    );
  });

  it("ne juge rien tant que les bureaux ne sont pas chargés", () => {
    expect(
      preselectedSlot({ initial: { x: 5, y: 5 }, occupied: [], free: [], ready: false }),
    ).toEqual({
      slot: { x: 5, y: 5 },
      notice: null,
    });
  });
});

describe("latePreselection : présélection jugée quand les bureaux arrivent après l'ouverture", () => {
  const occupied = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ];
  const freeNow = [
    { x: 1, y: -1 },
    { x: 2, y: 0 },
  ];
  const base = { initial: { x: 1, y: 0 }, occupied, free: freeNow, ready: true, resolved: false };

  it("ne juge rien tant que les bureaux ne sont pas prêts", () => {
    expect(latePreselection({ ...base, ready: false })).toBeNull();
  });

  it("ne juge qu'une fois : après la résolution, plus rien", () => {
    expect(latePreselection({ ...base, resolved: true })).toBeNull();
  });

  it("remplace une cellule prise par la plus proche libre, avec le message", () => {
    const result = latePreselection(base);
    expect(result?.notice).toBe(PRESELECTION_TAKEN_NOTICE);
    expect(freeNow).toContainEqual(result?.slot);
  });

  it("garde la présélection si elle est libre, sans message", () => {
    expect(latePreselection({ ...base, initial: { x: 2, y: 0 } })).toEqual({
      slot: { x: 2, y: 0 },
      notice: null,
    });
  });

  it("sans présélection : résolu sans emplacement ni message", () => {
    expect(latePreselection({ ...base, initial: null })).toEqual({ slot: null, notice: null });
  });
});
