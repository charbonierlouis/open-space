import { connection } from "next/server";
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import {
  addBreakRoom,
  getBreakRoom,
  removeBreakRoom,
} from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  await connection();
  return getBreakRoom(request, getOrganisationDeps());
}

export async function POST(request: Request) {
  return addBreakRoom(request, getOrganisationDeps());
}

export async function DELETE(request: Request) {
  return removeBreakRoom(request, getOrganisationDeps());
}
