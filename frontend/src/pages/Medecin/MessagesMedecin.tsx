import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesMedecin() {
  return (
    <RoleMessages
      title={tx("Messages medecin | Aulia Care")}
      description={tx("Messagerie medecin avec medecins, infirmiers et services para-medicaux autorises.")}
    />
  );
}
