import { Link } from "react-router-dom";
import UserMetaCard from "../../../components/UserProfile/UserMetaCard";
import UserInfoCard from "../../../components/UserProfile/UserInfoCard";
import UserAddressCard from "../../../components/UserProfile/UserAddressCard";
import { tx } from "../../../i18n";
import { Panel } from "./shared";

/** Onglet 14 — le même profil que pour tous les autres comptes. */
export default function Profil() {
  return (
    <Panel title="Profile" action={<Link to="/securite-compte" className="text-sm text-brand-600 hover:underline">{tx("Sécurité de mon compte (mot de passe, double authentification)")}</Link>}>
      <div className="space-y-6">
        <UserMetaCard />
        <UserInfoCard />
        <UserAddressCard />
      </div>
    </Panel>
  );
}
