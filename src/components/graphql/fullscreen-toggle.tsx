import { Button } from "@health-samurai/react-components";
import { Fullscreen, Minimize2 } from "lucide-react";

/** The REST console's full screen toggle; Esc also leaves full screen. */
export function FullscreenToggle({
	maximized,
	onToggle,
}: {
	maximized: boolean;
	onToggle: (maximized: boolean) => void;
}) {
	if (!maximized) {
		return (
			<Button
				variant="link"
				size="small"
				onClick={() => onToggle(true)}
				aria-label="Full screen"
			>
				<Fullscreen />
			</Button>
		);
	}
	return (
		<Button
			variant="primary"
			size="small"
			onClick={() => onToggle(false)}
			aria-label="Exit full screen"
		>
			<Minimize2 />
		</Button>
	);
}
