// Version navigateur de mammoth (#153), chargée à la demande : mêmes types que le paquet.
declare module "mammoth/mammoth.browser.min" {
  import type mammoth from "mammoth";
  const value: typeof mammoth;
  export default value;
}
