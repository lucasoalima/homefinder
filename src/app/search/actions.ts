"use server";
import { redirect } from "next/navigation";
import { startSearch } from "@/collect/service";

export async function startSearchAction() {
  const id = startSearch();
  redirect(`/search/${id}`);
}
