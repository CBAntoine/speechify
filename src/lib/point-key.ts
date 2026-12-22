/** How one item of a set is tracked: "<find id>/<n>". */
export const pointKey = (locationId: string, index: number) => `${locationId}/${index}`;
