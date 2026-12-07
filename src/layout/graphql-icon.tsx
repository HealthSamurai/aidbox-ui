export function GraphqlIcon(props: React.SVGProps<SVGSVGElement>) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			{...props}
		>
			<polygon points="12 3 19.79 7.5 19.79 16.5 12 21 4.21 16.5 4.21 7.5" />
			<polygon points="12 3 19.79 16.5 4.21 16.5" />
			<g fill="currentColor" stroke="none">
				<circle cx="12" cy="3" r="2" />
				<circle cx="19.79" cy="7.5" r="2" />
				<circle cx="19.79" cy="16.5" r="2" />
				<circle cx="12" cy="21" r="2" />
				<circle cx="4.21" cy="16.5" r="2" />
				<circle cx="4.21" cy="7.5" r="2" />
			</g>
		</svg>
	);
}
