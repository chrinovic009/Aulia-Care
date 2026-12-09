import { useState, useEffect } from "react";
import { useModal } from "../../hooks/useModal";
import { Modal } from "../ui/modal";
import Button from "../ui/button/Button";
import Input from "../form/input/InputField";
import Label from "../form/Label";
import { useAuth } from "../../context/AuthContext";
import { tx, txn } from "../../i18n";

export default function UserInfoCard() {
  const { isOpen, openModal, closeModal } = useModal();
  const { currentUser, updateProfile } = useAuth();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [facebook, setFacebook] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [instagram, setInstagram] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!currentUser) return;

    setFirstName(currentUser.firstName || "");
    setLastName(currentUser.lastName || "");
    setEmail(currentUser.email || "");
    setPhone(currentUser.phone || "");
    setBio(currentUser.bio || "");
    setFacebook(currentUser.facebookUrl || "");
    setWhatsapp(currentUser.whatsappUrl || "");
    setLinkedin(currentUser.linkedinUrl || "");
    setInstagram(currentUser.instagramUrl || "");
  }, [currentUser]);

  const handleSave = async () => {
    if (!currentUser) return;

    setSaveError("");
    const updated = await updateProfile({
      firstName,
      lastName,
      email,
      phone,
      bio,
      facebookUrl: facebook,
      whatsappUrl: whatsapp,
      linkedinUrl: linkedin,
      instagramUrl: instagram,
    });

    if (!updated) {
      setSaveError("La mise à jour n’a pas été enregistrée. Vérifiez les informations puis réessayez.");
      return;
    }

    try {
      // Patient identity is never kept in browser storage (shared workstations).
      localStorage.removeItem("patientName");
    } catch {
      // ignore
    }

    closeModal();
  };

  if (!currentUser) {
    return null;
  }

  return (
    <div className="p-5 border border-gray-200 rounded-2xl dark:border-gray-800 lg:p-6">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h4 className="text-lg font-semibold text-gray-800 dark:text-white/90 lg:mb-6">
            {tx("Informations personnelles")}
          </h4>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-7 2xl:gap-x-32">
            <div>
              <p className="mb-2 text-xs leading-normal text-gray-500 dark:text-gray-400">
                {tx("Nom")}
              </p>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                {txn(firstName)}
              </p>
            </div>

            <div>
              <p className="mb-2 text-xs leading-normal text-gray-500 dark:text-gray-400">
                {tx("Prénom")}
              </p>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                {txn(lastName)}
              </p>
            </div>

            <div>
              <p className="mb-2 text-xs leading-normal text-gray-500 dark:text-gray-400">
                {tx("Courriel")}
              </p>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                {txn(email)}
              </p>
            </div>

            <div>
              <p className="mb-2 text-xs leading-normal text-gray-500 dark:text-gray-400">
                {tx("Téléphone")}
              </p>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                {txn(phone)}
              </p>
            </div>

            <div className="col-span-1 lg:col-span-2">
              <p className="mb-2 text-xs leading-normal text-gray-500 dark:text-gray-400">
                {tx("Bio")}
              </p>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                {txn(bio)}
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={openModal}
          className="flex w-full items-center justify-center gap-2 rounded-full border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-700 shadow-theme-xs hover:bg-gray-50 hover:text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-white/[0.03] dark:hover:text-gray-200 lg:inline-flex lg:w-auto"
        >
          <svg
            className="fill-current"
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M15.0911 2.78206C14.2125 1.90338 12.7878 1.90338 11.9092 2.78206L4.57524 10.116C4.26682 10.4244 4.0547 10.8158 3.96468 11.2426L3.31231 14.3352C3.25997 14.5833 3.33653 14.841 3.51583 15.0203C3.69512 15.1996 3.95286 15.2761 4.20096 15.2238L7.29355 14.5714C7.72031 14.4814 8.11172 14.2693 8.42013 13.9609L15.7541 6.62695C16.6327 5.74827 16.6327 4.32365 15.7541 3.44497L15.0911 2.78206ZM12.9698 3.84272C13.2627 3.54982 13.7376 3.54982 14.0305 3.84272L14.6934 4.50563C14.9863 4.79852 14.9863 5.2734 14.6934 5.56629L14.044 6.21573L12.3204 4.49215L12.9698 3.84272ZM11.2597 5.55281L5.6359 11.1766C5.53309 11.2794 5.46238 11.4099 5.43238 11.5522L5.01758 13.5185L6.98394 13.1037C7.1262 13.0737 7.25666 13.003 7.35947 12.9002L12.9833 7.27639L11.2597 5.55281Z"
              fill=""
            />
          </svg>
          {tx("Modifier")}
        </button>
      </div>

      <Modal isOpen={isOpen} onClose={closeModal} className="max-w-[700px] m-4">
        <div className="no-scrollbar relative w-full max-w-[700px] overflow-y-auto rounded-3xl bg-white p-4 dark:bg-gray-900 lg:p-11">
          <div className="px-2 pr-14">
            <h4 className="mb-2 text-2xl font-semibold text-gray-800 dark:text-white/90">
              {tx("Modifier vos informations personnelles")}
            </h4>
            <p className="mb-6 text-sm text-gray-500 dark:text-gray-400 lg:mb-7">
              {tx("Mettez à jour vos informations personnelles et vos liens sociaux ici.")}
            </p>
          </div>
          <form className="flex flex-col">
            {saveError ? <p role="alert" className="mx-2 mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{txn(saveError)}</p> : null}
            <div className="custom-scrollbar h-[450px] overflow-y-auto px-2 pb-3">
              <div>
                <h5 className="mb-5 text-lg font-medium text-gray-800 dark:text-white/90 lg:mb-6">
                  {tx("Liens Sociaux")}
                </h5>

                <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2">
                  <div>
                    <Label>{tx("Facebook")}</Label>
                    <Input
                      type="text"
                      value={facebook}
                      onChange={(e) => setFacebook(e.target.value)}
                    />
                  </div>

                  <div>
                    <Label>{tx("Whatsapp")}</Label>
                    <Input type="text" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
                  </div>

                  <div>
                    <Label>{tx("LinkedIn")}</Label>
                    <Input type="text" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
                  </div>

                  <div>
                    <Label>{tx("Instagram")}</Label>
                    <Input type="text" value={instagram} onChange={(e) => setInstagram(e.target.value)} />
                  </div>
                </div>
              </div>
              <div className="mt-7">
                <h5 className="mb-5 text-lg font-medium text-gray-800 dark:text-white/90 lg:mb-6">
                  {tx("Information personnelle")}
                </h5>

                <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2">
                  <div className="col-span-2 lg:col-span-1">
                    <Label>{tx("Prénom")}</Label>
                    <Input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  </div>

                  <div className="col-span-2 lg:col-span-1">
                    <Label>{tx("Nom")}</Label>
                    <Input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                  </div>

                  <div className="col-span-2 lg:col-span-1">
                    <Label>{tx("Courriel")}</Label>
                    <Input type="text" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>

                  <div className="col-span-2 lg:col-span-1">
                    <Label>{tx("Téléphone")}</Label>
                    <Input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>

                  <div className="col-span-2">
                    <Label>{tx("Bio")}</Label>
                    <Input type="text" value={bio} onChange={(e) => setBio(e.target.value)} />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 px-2 mt-6 lg:justify-end">
              <Button size="sm" variant="outline" onClick={closeModal}>
                {tx("Fermer")}
              </Button>
              <Button size="sm" onClick={() => void handleSave()}>
                {tx("Enregistrer les modifications")}
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
