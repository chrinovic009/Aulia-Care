import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesLaboratoire() {
  return (
    <RoleMessages
      title={tx("Messages laboratoire | Aulia Care")}
      description={tx("Messagerie laboratoire avec medecins et services para-medicaux autorises.")}
    />
  );
}
