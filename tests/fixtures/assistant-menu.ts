import type { AssistantItem, RestaurantInfo } from "@/lib/assistant";

const base: AssistantItem = {
  id: "",
  slug: "",
  name: "",
  description: null,
  imageUrl: null,
  category: "Burgers",
  priceCents: 1099,
  fromPrice: false,
  needsChoice: false,
  dietaryTags: [],
  keywords: [],
  ingredients: [],
  kidFriendly: false,
  removals: [],
  sortOrder: 0,
};

const rem = (...names: string[]) => names.map((name) => ({ id: `opt-${name.toLowerCase()}`, name }));

/** A small burger-restaurant menu with the awkward cases the spec calls out. */
export const BURGER_MENU: AssistantItem[] = [
  {
    ...base,
    id: "smash",
    slug: "single-smash-burger",
    name: "Single Smash Burger",
    description: "Beef patty with pickles, onions and cheese",
    keywords: ["smash"],
    dietaryTags: ["halal"],
    kidFriendly: true,
    removals: rem("Pickles", "Onions", "Cheese"),
  },
  {
    ...base,
    id: "veggie",
    slug: "veggie-burger",
    name: "Veggie Burger",
    priceCents: 999,
    dietaryTags: ["vegetarian", "halal"],
    removals: rem("Pickles"),
    sortOrder: 1,
  },
  {
    ...base,
    id: "onionring",
    slug: "onion-rings",
    name: "Onion Rings",
    category: "Sides",
    priceCents: 599,
    dietaryTags: ["vegetarian"],
    ingredients: ["onion"],
    sortOrder: 2,
  },
  {
    ...base,
    id: "fries",
    slug: "french-fries",
    name: "French Fries",
    category: "Sides",
    priceCents: 499,
    kidFriendly: true,
    sortOrder: 3,
  },
  {
    ...base,
    id: "salad",
    slug: "garden-salad",
    name: "Garden Salad",
    category: "Salads",
    priceCents: 899,
    dietaryTags: ["vegan", "gluten-free"],
    ingredients: ["lettuce", "tomato"],
    sortOrder: 4,
  },
  {
    ...base,
    id: "shake",
    slug: "peanut-butter-shake",
    name: "Peanut Butter Shake",
    category: "Drinks",
    priceCents: 699,
    ingredients: ["peanut butter"],
    sortOrder: 5,
  },
  {
    ...base,
    id: "cola",
    slug: "cola",
    name: "Cola",
    category: "Drinks",
    priceCents: 299,
    sortOrder: 6,
  },
  {
    ...base,
    id: "wings",
    slug: "chicken-wings",
    name: "4pc Chicken Wings",
    category: "Mains",
    priceCents: 1299,
    dietaryTags: ["halal"],
    sortOrder: 7,
  },
  {
    ...base,
    id: "combo",
    slug: "combo-burger",
    name: "Combo Burger",
    priceCents: 1499,
    fromPrice: true,
    needsChoice: true,
    sortOrder: 8,
  },
];

export const RESTAURANT: RestaurantInfo = {
  name: "Test Cafe",
  contactPhone: "555-0100",
  contactEmail: "hello@testcafe.example",
  deliveryEnabled: false,
  allergenNotice: null,
};

/** Orders in the last 60 days, by item id. */
export const POPULARITY: Record<string, number> = { wings: 80, smash: 50, veggie: 10 };
