import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesReception() {
  return (
    <RoleMessages
      title={tx("Messages reception | Aulia Care")}
      description={tx("Messagerie reception avec receptionnistes et patients autorises.")}
    />
  );
}
