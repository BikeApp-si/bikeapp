date: 2026-12-18
series: industry

# Bike for a school: admissions, fees, attendance and report cards

A school of a few hundred children is run by a small office: a principal, someone at the front desk who handles admissions and records, an accountant who keeps the fees, and the teachers. Their year has a fixed rhythm, from applications to fee instalments to report cards, and much of it still runs on registers, receipt books and spreadsheets. This post walks through setting Bike up for a CBSE school in India, and then a term of work in it. Every screenshot is from Greenfield Public School, a test school in Bengaluru we keep in Bike with sample data, so the people, children and amounts are made up, but the screens are the real product.

## Start from a ready set

A business usually starts Bike from its own documents. A school doesn't have to. Bike has a ready app set for a K-12 school following CBSE, in beta, written from CBSE's bye-laws and assessment scheme. It holds six apps:

- **Classes and students:** classes and sections with their class teachers, students with admission and roll numbers, and transfer certificates.
- **Admissions:** enquiries, then applications, through their steps to a new student.
- **Fees:** fee structures by class, a fee card for each student, payments, concessions, and what is owing and overdue.
- **Attendance:** absences by section and date, with the reason and when the parents were called.
- **Exams and report cards:** the year's exams, marks per subject and each term's report card.
- **Staff leave:** leave for teachers and staff, and who takes their periods.

An admin adds the set from Home, under "Or start from an app set", in three steps: pick the apps, say who fills each role, then check the plan and click Add these apps. It uses no AI. Greenfield's principal, Meera Krishnan, added it on April 1, 2026, the start of the school's year.

The roles are filled by job title. The set knows that a Principal or Headmistress approves concessions and leave, an Office administrator keeps admissions and records, an Accountant or Fee clerk keeps the fees, and a Teacher, PGT or TGT fills in marks. Bike suggests who fills each from the team list, and the admin confirms.

The set also says plainly what it leaves out: parents and students don't sign in, because Bike is for the school's staff; messages to parents are made by the staff, who call or write; timetables, transport, the library, and filing with CBSE, UDISE+ or the state are not in this version.

![Greenfield's Home for the principal: the school's six apps, and Do it yourself for the everyday jobs](app-school-home.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

The school's Settings hold what makes it Indian: rupees, numbers written 12,34,567, dates like 14 Nov 2026, and a year that starts in April.

## The office: classes, sections and students

Rahul Verma, the office administrator, sets up the classes and their sections first: Class 6 with 6 A and 6 B, Class 7 with 7 A, each section with its class teacher and room. Then the students, each with an admission number, class, section and roll number, and the family's details.

![Classes and students for the office: each student with admission number, class, section and roll number](app-school-students.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

## Admissions

An enquiry comes in by phone. The office adds it, and it moves from New to Contacted to Applied. The application holds the child's details, the class applied for, the parents, the last school, and the documents: birth certificate, transfer certificate from the last school, the last report card.

An application moves through Interaction, when the family meets the school, to Offered, and then Admitted, or Declined or Withdrawn. When an interaction is set, the principal is told. The record's buttons are only the moves allowed from where it stands: for Aarav Sharma, offered a seat in Class 6, that is Back to Interaction, Decline, Withdrawn and Admit.

![Aarav Sharma’s application, offered a seat in Class 6, with the moves allowed from Offered](app-school-admission.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

When Rahul clicks Admit, three things happen by themselves, each one a rule in the set:

1. Aarav is added to Students, in Class 6.
2. Because he has no section yet, the office is told to give him one, with an admission number.
3. A fee card for the year is added for him in Fees, charged the year's fee for Class 6.

## Fees

Sunita Rao, the accountant, enters the year's fee structure for each class once. For Class 6 at Greenfield: tuition of ₹48,000 and annual charges of ₹6,000, ₹54,000 for the year, due in four instalments on the 10th of April, July, October and January. A fee structure is kept by date, so next year's can be entered without losing this year's.

Each student's fee card works out what is owing, what was due by now, what is overdue, and the last due date. Fees are kept as a ledger: a fee card is charged, a payment is taken off, an approved concession is taken off, and nothing is ever rubbed out.

Riya Iyer's family paid the first instalment of ₹13,500 by UPI. With three instalments due by October, her card shows ₹40,500 owing and ₹27,000 overdue.

![Fee cards for the accountant: each student’s fee for the year, what is owing, due by now and overdue](app-school-fees.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

When Sunita records a payment, she picks the fee card, the amount and how it was paid: UPI, cash, card, cheque or bank transfer. A payment can't be more than what is owing. A week after each instalment is due, Bike tells her which fee cards have fees overdue.

A concession, such as one for a sibling or for staff children, waits on the principal. Once she approves it, it is taken off what is owing.

## Attendance

Class teachers mark absences, not every present child. Kavya Menon, class teacher of 6 A, marks Riya absent today and doesn't know why. The set's rule says an absence with no known reason waits on the class teacher to call the parents, so it is now in Kavya's Inbox, and the count beside Attendance shows it.

![Kavya’s Inbox: Riya Iyer’s absence, waiting on her to call the parents](app-school-inbox.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

Arjun Pillai, class teacher of 6 B, opens Attendance at the same time and doesn't see Riya's absence at all. Each class teacher sees the absences of their own section. The principal and the office see all of them.

## Exams and report cards

At the end of a term, Kavya fills in each student's report card. For each subject she enters the internal assessment, out of 20, and the exam, out of 80. Bike adds them up and gives the grade on CBSE's scale. Riya's English, 18 and 74, is 92, an A1. Her Mathematics, 15 and 52, is 67, a B2.

When the card is complete, Kavya sends it to the principal. It moves from Draft to Ready to check, and waits in Meera's Inbox to be checked and issued. Kavya can't issue it herself; only the principal can.

## Staff leave

A teacher asks for leave in Staff leave, and it waits on the principal. When she approves it, the teacher and the office are told. The office then adds the substitutions, period by period, and each substitute is told about the period they take. Everyone sees their own leave; substitutes see their own substitutions.

## Who sees what

Every app in the set says who can see and do what, and Bike checks it on every read and write; the database checks it again on its own. In Fees, for example, the accountant sees every fee card and can add and edit them, the principal sees all of them and moves concessions, and everyone else sees nothing. Teachers never see the school's fees.

![Customize beside Fees: its steps, and who can see and do what, with the accountant and the principal each named](app-school-customize.jpg "A real screenshot of Bike, from Greenfield Public School, a made-up school.")

So Kavya's sidebar shows Classes and students, Attendance, Exams and report cards and Staff leave. No Fees, no Admissions, no Accounts, no Audit log.

## When the school wants something different

Every school does things a little differently, and the set is only a start. Meera opens Fees and clicks Customize, beside Data, and says what should change:

> Add a late fee of ₹500 when an instalment is more than 30 days overdue.

Bike replies with the change in plain words and a preview of the app as it will be: new parts marked, changed parts struck through, what it does to today's rows, and anything in other apps that reads what is changing, under Also changes. Nothing is live until she clicks Apply, and every version of the app is kept. The post [Customize: change an app by saying what should change](/blog/customize-change-an-app-in-plain-words) goes through it in detail.

## The record

Every admission, payment, absence and grade is on the Audit log: who made it, which app, what changed, and when. Rules that ran are listed by their name. Only admins see it, and it downloads as a CSV. A payment entered against the wrong fee card is reversed, not rubbed out, so the school's fee records always add up and can be checked.

## Set it up for your school

Add the K-12 school set, say who fills each role, add your classes and students, and enter this year's fees. Then change anything in Customize as the school needs. The [schools page](/solutions/schools) lists what is in the set.

[Start free](/signup), or read the post on [everyday work in Bike](/blog/everyday-work-point-and-click-for-everyone).
