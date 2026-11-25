import { describeOrganisationRepositoryContract } from "./organisation-repository-contract";
import { InMemoryOrganisationUnitOfWork } from "./in-memory-organisation";

describeOrganisationRepositoryContract(
  "InMemoryOrganisationUnitOfWork",
  () => new InMemoryOrganisationUnitOfWork(),
);
