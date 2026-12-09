import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesSupAdmin() {
  return <RoleMessages title={tx("Aulia Care | Messagerie Super Admin")} description={tx("Canal institutionnel sécurisé entre le Super Admin et les administrateurs de l’établissement.")} />;
}
