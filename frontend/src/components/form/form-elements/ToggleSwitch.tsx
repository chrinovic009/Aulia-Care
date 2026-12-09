import ComponentCard from "../../common/ComponentCard";
import Switch from "../switch/Switch";
import { tx } from "../../../i18n";

export default function ToggleSwitch() {
  const handleSwitchChange = (checked: boolean) => {
    console.log("Switch is now:", checked ? "ON" : "OFF");
  };
  return (
    <ComponentCard title={tx("Toggle switch input")}>
      <div className="flex gap-4">
        <Switch
          label={tx("Default")}
          defaultChecked={true}
          onChange={handleSwitchChange}
        />
        <Switch
          label={tx("Checked")}
          defaultChecked={true}
          onChange={handleSwitchChange}
        />
        <Switch label={tx("Disabled")} disabled={true} />
      </div>{" "}
      <div className="flex gap-4">
        <Switch
          label={tx("Default")}
          defaultChecked={true}
          onChange={handleSwitchChange}
          color="gray"
        />
        <Switch
          label={tx("Checked")}
          defaultChecked={true}
          onChange={handleSwitchChange}
          color="gray"
        />
        <Switch label={tx("Disabled")} disabled={true} color="gray" />
      </div>
    </ComponentCard>
  );
}
