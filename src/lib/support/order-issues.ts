export const issues = {
  missing: ["Missing delivery", "Check the order status and delivery details. Don’t pay again while delivery is pending."],
  wrong: ["Incorrect product", "Compare the item with your receipt. Avoid redeeming a code you think is incorrect."],
  access: ["Access problem", "Follow the order’s usage instructions. Avoid repeated login attempts if access is blocked."],
  partial: ["Incomplete delivery", "Compare the delivered quantity with the quantity on your receipt."],
} as const;
export const remedies = { help: "Help with delivery", replacement: "Replacement review", refund: "Refund review" } as const;
