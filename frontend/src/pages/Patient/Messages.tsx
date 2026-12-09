import RoleMessages from "../../components/messages/RoleMessages";
import { tx } from "../../i18n";

export default function Messages() {
  return (
    <RoleMessages
      title={tx("Messages patient | Aulia Care")}
      description={tx("Messagerie sécurisée avec les professionnels autorisés de votre parcours de soins.")}
    />
  );
}
