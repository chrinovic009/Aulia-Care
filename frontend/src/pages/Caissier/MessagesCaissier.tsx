import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesCaissier() {
  return (
    <RoleMessages
      title={tx("Messages caissier | Aulia Care")}
      description={tx("Messagerie caissier avec medecins et services para-medicaux autorises.")}
    />
  );
}
