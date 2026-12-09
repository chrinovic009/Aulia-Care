import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function MessagesFinance() {
  return (
    <RoleMessages
      title={tx("Messages finance | Aulia Care")}
      description={tx("Messagerie sécurisée avec les personnels, l’administration et le super-administrateur.")}
    />
  );
}
