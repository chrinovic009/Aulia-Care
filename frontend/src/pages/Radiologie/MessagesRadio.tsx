import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesRadio() {
  return (
    <RoleMessages
      title={tx("Messages radiologie | Aulia Care")}
      description={tx("Messagerie radiologie avec médecins, manipulateurs et services demandeurs.")}
    />
  );
}
