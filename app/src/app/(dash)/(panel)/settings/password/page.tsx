import { requireUser } from "@/server/session";
import { ChangePasswordForm } from "@/components/change-password-form";

export default async function PasswordSettings() {
  await requireUser(["owner", "staff"]);
  return <ChangePasswordForm />;
}
