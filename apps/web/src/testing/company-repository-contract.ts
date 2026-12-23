import { describe, expect, it } from "vitest";
import type {
  CompanyUnitOfWork,
  OrganisationStore,
} from "@/features/organisation/application/ports";
import { createCompany, createLegacyCompany } from "@/features/organisation/domain/company";
import type { Company } from "@/features/organisation/domain/company";

const uuid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const owned = (n: number, ownerUserId: string): Company => {
  const result = createCompany({ id: uuid(n), now: n * 1000 }, { ownerUserId });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

/**
 * Suite de contrat du dépôt des entreprises : faux en mémoire ET Drizzle (PGlite, Postgres réel).
 * `create` renvoie une unité de travail sur une base vide.
 */
export function describeCompanyRepositoryContract(
  name: string,
  create: () => CompanyUnitOfWork | Promise<CompanyUnitOfWork>,
): void {
  describe(`contrat du dépôt des entreprises : ${name}`, () => {
    it("enregistre, relit par identifiant et par propriétaire (aller-retour complet)", async () => {
      const uow = await create();
      const company = owned(1, "user-a");
      await uow.run(({ companies }) => companies.save(company));
      await uow.run(async ({ companies }) => {
        expect(await companies.get(company.id)).toEqual(company);
        expect(await companies.findByOwner("user-a")).toEqual(company);
        expect(await companies.findByOwner("user-b")).toBeNull();
        expect(await companies.get(uuid(99))).toBeNull();
      });
    });

    it("met à jour une entreprise existante (renommage)", async () => {
      const uow = await create();
      const company = owned(1, "user-a");
      await uow.run(({ companies }) => companies.save(company));
      await uow.run(({ companies }) =>
        companies.save({ ...company, name: "Acme", updatedAt: 5000 }),
      );
      await uow.run(async ({ companies }) => {
        expect(await companies.get(company.id)).toMatchObject({ name: "Acme", updatedAt: 5000 });
      });
    });

    it("enregistre et relit le réglage « Laisser le CEO confier directement » (#88)", async () => {
      const uow = await create();
      const company = owned(1, "user-a");
      await uow.run(({ companies }) => companies.save(company));
      expect(await uow.run(({ companies }) => companies.get(company.id))).toMatchObject({
        ceoAutoAssign: false,
      });
      await uow.run(({ companies }) => companies.save({ ...company, ceoAutoAssign: true }));
      expect(await uow.run(({ companies }) => companies.get(company.id))).toMatchObject({
        ceoAutoAssign: true,
      });
    });

    it("retrouve l'entreprise héritée (sans propriétaire), et plus rien une fois rattachée", async () => {
      const uow = await create();
      const legacy = createLegacyCompany({ id: uuid(1), now: 1000 });
      await uow.run(({ companies }) => companies.save(legacy));
      await uow.run(async ({ companies }) => {
        expect(await companies.findUnowned()).toEqual(legacy);
        await companies.save({ ...legacy, ownerUserId: "user-a", claimedLegacy: true });
      });
      await uow.run(async ({ companies }) => {
        expect(await companies.findUnowned()).toBeNull();
        expect(await companies.findByOwner("user-a")).toMatchObject({
          id: legacy.id,
          claimedLegacy: true,
        });
      });
    });

    it("compte les entreprises (héritée et possédées comprises)", async () => {
      const uow = await create();
      const before = await uow.run(({ companies }) => companies.count());
      await uow.run(({ companies }) =>
        companies.save(createLegacyCompany({ id: uuid(1), now: 1 })),
      );
      await uow.run(({ companies }) => companies.save(owned(2, "user-a")));
      expect(await uow.run(({ companies }) => companies.count())).toBe(before + 2);
    });

    it("refuse une seconde entreprise pour le même propriétaire (filet d'unicité)", async () => {
      const uow = await create();
      await uow.run(({ companies }) => companies.save(owned(1, "user-a")));
      await expect(
        uow.run(({ companies }) => companies.save(owned(2, "user-a"))),
      ).rejects.toThrow();
    });

    it("lockResolution se résout (verrou tenu jusqu'à la fin de la transaction)", async () => {
      const uow = await create();
      await expect(uow.run(({ companies }) => companies.lockResolution())).resolves.toBeUndefined();
    });

    it("annule tout quand le travail lève une erreur", async () => {
      const uow = await create();
      await expect(
        uow.run(async ({ companies }) => {
          await companies.save(owned(1, "user-a"));
          throw new Error("échec");
        }),
      ).rejects.toThrow("échec");
      await uow.run(async ({ companies }) => {
        expect(await companies.findByOwner("user-a")).toBeNull();
      });
    });
  });
}

/**
 * Suite de contrat de la lecture de la limite d'agents (#409) : ce que la répartition d'une
 * entreprise lit est ce que le réglage de CETTE entreprise a enregistré. Base vide au départ.
 */
export function describeAgentLimitContract(
  name: string,
  create: () => Promise<{ companies: CompanyUnitOfWork; store: OrganisationStore }>,
): void {
  describe(`contrat de la limite d'agents : ${name}`, () => {
    it("vaut 3 par défaut, puis la valeur enregistrée, sans influencer une autre entreprise", async () => {
      const { companies, store } = await create();
      const [a, b] = [owned(1, "user-a"), owned(2, "user-b")];
      const limitOf = (id: string) =>
        store.forCompany(id).run(({ agentLimit }) => agentLimit.get());
      await companies.run(async (tx) => {
        await tx.companies.save(a);
        await tx.companies.save(b);
      });
      expect([await limitOf(a.id), await limitOf(b.id)]).toEqual([3, 3]);
      await companies.run((tx) => tx.companies.save({ ...a, maxConcurrentAgents: 8 }));
      expect([await limitOf(a.id), await limitOf(b.id)]).toEqual([8, 3]);
      expect(await companies.run((tx) => tx.companies.get(a.id))).toMatchObject({
        maxConcurrentAgents: 8,
      });
    });
  });
}
