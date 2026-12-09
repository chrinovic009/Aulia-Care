import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesAdmin() {
  return (
    <RoleMessages
      title={tx("Aulia Care | Messagerie Administratifs")}
      description={tx("Messagerie administratifs avec medecins et services para-medicaux autorises.")}
    />
  );
}
