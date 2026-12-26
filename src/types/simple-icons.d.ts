declare module "simple-icons" {
  export interface SimpleIcon {
    title: string;
    slug: string;
    hex: string;
    source: string;
    svg: string;
    path: string;
  }
  const icons: Record<string, SimpleIcon>;
  export = icons;
}
