import { connection } from "next/server";
import { Suspense } from "react";
import { defaultModel } from "@/lib/models";
import Checker from "./checker";

// MODEL is read per request, so a deployed container can change it without a rebuild.
async function CheckerWithDefault() {
  await connection();
  return <Checker defaultModel={defaultModel()} />;
}

export default function Home() {
  return (
    <Suspense>
      <CheckerWithDefault />
    </Suspense>
  );
}
