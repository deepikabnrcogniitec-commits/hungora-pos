# Restaurant onboarding

Allow about two hours for a menu of 60 dishes, most of it for the menu list. Do it before a quiet day, not during service.

## Collect first

Legal name, address, GSTIN and FSSAI number, logo (PNG or JPG), menu with prices and GST rates, table list, staff names and roles, printer models and addresses, UPI ID.

## Set up, in this order

1. **Create the owner.** Open the setup link from the server log, choose **Set up my restaurant**, and fill in the restaurant and owner. To practise first, choose **Try a sample restaurant** instead; the README explains how to move on from it.
2. **Settings, Restaurant.** Address, GSTIN, currency and logo. The currency is fixed after the first payment. UPI codes appear only with rupees. These print on every bill. Set the GST state code, which decides between CGST with SGST and IGST.
3. **Settings, Taxes and charges.** Ask your accountant for the right GST rates and whether menu prices already include GST. Set rounding, packaging and delivery charges, the discount staff may give alone, and the time your business day starts if you close after midnight.
4. **Settings, Payments and loyalty.** Turn payment methods on or off. Add your UPI ID to print a QR code on unpaid bills.
5. **Settings, Kitchen stations.** For example Tandoor, Main Kitchen, Bar. Each gets its own tickets.
6. **Menu.** Add categories and choose the station for each. Add dishes one by one, or choose Upload list, get the template, fill it in a spreadsheet and upload it. Every row is checked before anything is saved.
7. **Tables.** Choose Edit floor plan, add floors and tables, and drag them to match the room.
8. **Staff.** Add each person with a role. They choose their own password at the first sign-in.
9. **Printing.** Follow the [printer guide](PRINTERS.md) and print a test page.
10. **Inventory (optional).** Add ingredients and opening stock, then add a recipe to each dish. Stock only goes down for dishes with a recipe.
11. **Integrations (optional).** Needs partner details from Swiggy or Zomato.

## Test before opening

- [ ] Dine-in: order from a phone, see it in the kitchen, mark it ready, bill it, pay cash, check the change and the printed bill
- [ ] Takeaway: Send and bill, then pay by UPI
- [ ] A bill with a discount and a split payment
- [ ] Cancel a dish and refund one of the test bills
- [ ] Check the GST lines on a printed bill with your accountant
- [ ] Open and close the cash drawer
- [ ] Look at the sales and GST reports
- [ ] Take a backup and restore it into a second database

Test bills stay in the records, because finished transactions are never deleted. Practise on a separate demo database, or refund the test bills.

## First week

Count cash with Cash drawer every night, compare the payment report with your bank and card machine, and watch the low-stock list for wrong recipes.
