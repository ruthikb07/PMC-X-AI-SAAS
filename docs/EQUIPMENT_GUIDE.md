# Plant and equipment guide

## Register a machine and record a shift

1. In **Schedule**, a project manager opens **Crew and equipment allocation**, creates an equipment pool, and sets its time zone, effective date and number of machines.
2. In **Equipment**, select the work date. Under **Manage equipment assets**, give the machine its own asset code and assign it to the pool. Use a different code for each physical machine.
3. A project member can now record a shift. Enter a reference, start and end times, operating minutes, idle minutes and downtime minutes. For example, a shift from 08:00 to 12:00 can contain 170 operating minutes, 30 idle minutes and 40 downtime minutes. Explain downtime and select the applicable reservation if the machine was booked.
4. Save the shift. **Daily machine utilization** compares recorded machines with reserved machines. The operating share in this example is 170 ÷ 240, or 70.8%. Two machines booked and one logged means that the register has a time sheet for one machine.

The form uses the pool's local clock. Split a shift spanning two work dates at midnight. Use **Clock change adjustments** for repeated local times, such as the first or second occurrence of 01:30 when clocks move back. To correct an entry, open **Correct shift** and give the reason. **Void shift** removes the shift from current totals and preserves its history.

## Schedule and complete maintenance

1. A project manager opens **Maintenance**, selects the machine and opens **Schedule a service**. Give the job a unique service reference. Choose preventive or corrective work, set the due date and describe the work. A scheduled job past its due date is marked overdue.
2. When the work is done, a project member opens **Complete service**, records the actual date, identifies the technician or provider and describes the work performed. For downtime-related repairs, select the original shift. The selection shows the machine's recorded downtime minutes, date and cause.
3. Select **Save service completion**. The record shows the service plan, technician, actual date and linked shift revision. Open **Service history** to see who recorded each change and why.

A manager can reschedule or cancel an outstanding job. The last person to record a completion or a project manager can correct a completed entry. If the shift later changes, the service record continues to show the original downtime minutes and flags the newer shift revision. Recording service work does not issue a safety permit or authorize a machine's return to service.

## Record an equipment hire

1. A project manager opens **Rentals** and **Book equipment**. Enter the agreed first and last hire dates, then select the machine and supplier. The list shows the machine revision effective on the first date and the active supplier revision.
2. Enter the currency, daily or prorated weekly rate, and agreed terms. Both the first and last dates count. The preview shows the number of days and the estimated hire charge. A weekly rate of 100.0050 for seven days, for example, gives a rounded estimate of 100.01. Save the booking after checking the terms.
3. On delivery, choose **Receive machine** and record the actual date and docket reference in the reason. The current agreement shows the estimated hire through today in the machine's time zone. On return, choose **Return machine** and record the actual off-hire date. The same seven-day booking returned after three calendar days gives an estimate of 42.86.
4. If both dockets arrive together, choose **Record completed hire** and enter both dates. The app checks actual custody against other agreements for the same machine. An open hire must be closed before recording a later receipt that overlaps it.
5. Open **Agreement history** to see the original dates, rate, terms, supplier, machine and each revision. **Revise booking** changes terms before receipt. **Correct movement dates** records a reasoned correction after receipt or return.

Hire estimates cover the entered base rate and currency. Supplier invoicing, taxes, deductions and payment decisions have their own workflows.
