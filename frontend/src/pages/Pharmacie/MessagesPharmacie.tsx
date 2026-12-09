import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesPharmacie() {
  return (
    <RoleMessages
      title={tx("Messages pharmacie | Aulia Care")}
      description={tx("Messagerie pharmacie avec medecins et services para-medicaux autorises.")}
    />
  );
}
