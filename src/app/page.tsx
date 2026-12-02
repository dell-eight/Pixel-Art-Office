import { redirect } from "next/navigation";

/** The studio is the front door. The film runner lives at /console. */
export default function Home() {
  redirect("/studio");
}
