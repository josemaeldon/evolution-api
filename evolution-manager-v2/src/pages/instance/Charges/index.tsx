import { InteractiveDiagnostics } from "@/components/interactive-diagnostics";
import { SicoobSettings } from "@/components/sicoob-settings";
import { useInstance } from "@/contexts/InstanceContext";

export function Charges() {
  const { instance } = useInstance();

  return <div className="mx-auto w-full max-w-5xl">{instance?.name && <div className="space-y-6"><SicoobSettings instanceName={instance.name} /><InteractiveDiagnostics key={instance.name} instanceName={instance.name} /></div>}</div>;
}
