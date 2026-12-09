import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesInfirmier() {
  return (
    <RoleMessages
      title={tx("Messages infirmier | Aulia Care")}
      description={tx("Messagerie infirmier avec contacts autorises par role et patients surveilles.")}
    />
  );
}
