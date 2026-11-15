/* EXAMPLE DATA - fictional Projects store (projects-store schema_version 1). Placeholder names only. */
window.DASH_EXAMPLE_PROJECTS = {
 "schema_version": 1,
 "updated_at": "2026-10-19T06:45:00-05:00",
 "example": true,
 "today_one_thing": {
  "card_id": "PLAN-A",
  "reason": "Send the riser markup today.",
  "set_on": "2026-10-19"
 },
 "plans": [
  {
   "id": "PLAN-A",
   "name": "Accounts",
   "account": "Acme Fab",
   "column": "now",
   "order": 0,
   "one_thing_next": "Send the riser markup today.",
   "buckets": [
    {
     "id": "B1",
     "name": "Follow-ups"
    },
    {
     "id": "B2",
     "name": "Waiting on"
    },
    {
     "id": "B3",
     "name": "Account touches"
    },
    {
     "id": "B4",
     "name": "Travel"
    }
   ],
   "tasks": [
    {
     "id": "PT-1",
     "title": "Send riser layout markup",
     "bucketId": "B1",
     "assignees": [
      "Jordan P."
     ],
     "status": "inProgress",
     "due": "2026-10-16",
     "priority": "urgent",
     "labels": [
      "Acme Fab"
     ],
     "account": "Acme Fab",
     "percent": 50,
     "start": null,
     "checklist": [
      {
       "id": "PT-1-C1",
       "title": "Pull drawings",
       "done": true
      },
      {
       "id": "PT-1-C2",
       "title": "Mark up risers",
       "done": false
      },
      {
       "id": "PT-1-C3",
       "title": "Send to team",
       "done": false
      }
     ],
     "notes": "Markup on sheet 3; confirm riser count."
    },
    {
     "id": "PT-2",
     "title": "Confirm detector spacing review",
     "bucketId": "B1",
     "assignees": [
      "Alex R."
     ],
     "status": "notStarted",
     "due": "2026-10-19",
     "priority": "medium",
     "labels": [
      "Northwind DC"
     ],
     "account": "Northwind DC",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-3",
     "title": "Quote follow-up call",
     "bucketId": "B1",
     "assignees": [],
     "status": "notStarted",
     "due": "2026-10-22",
     "priority": "important",
     "labels": [
      "Contoso Labs"
     ],
     "account": "Contoso Labs",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-4",
     "title": "Submittal comments back",
     "bucketId": "B2",
     "assignees": [
      "Priya M."
     ],
     "status": "inProgress",
     "due": "2026-10-21",
     "priority": "medium",
     "labels": [
      "Acme Fab"
     ],
     "account": "Acme Fab",
     "percent": 25,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-5",
     "title": "Site walk notes",
     "bucketId": "B2",
     "assignees": [
      "Chris T."
     ],
     "status": "notStarted",
     "due": null,
     "priority": "medium",
     "labels": [],
     "account": "Fabrikam Campus",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-6",
     "title": "Quarterly touch",
     "bucketId": "B3",
     "assignees": [
      "Sam K.",
      "Dana L."
     ],
     "status": "notStarted",
     "due": "2026-11-02",
     "priority": "low",
     "labels": [
      "Northwind DC"
     ],
     "account": "Northwind DC",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-7",
     "title": "Book trip to Example City",
     "bucketId": "B4",
     "assignees": [
      "Jordan P."
     ],
     "status": "completed",
     "due": "2026-10-14",
     "priority": "medium",
     "labels": [],
     "account": null,
     "percent": 100,
     "start": null,
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-8",
     "title": "Commissioning checklist",
     "bucketId": "B3",
     "assignees": [
      "Dana L."
     ],
     "status": "inProgress",
     "due": "2026-10-26",
     "priority": "medium",
     "labels": [],
     "account": "Fabrikam Campus",
     "percent": 60,
     "start": "2026-10-12",
     "checklist": [
      {
       "id": "PT-8-C1",
       "title": "Step 1",
       "done": true
      },
      {
       "id": "PT-8-C2",
       "title": "Step 2",
       "done": true
      },
      {
       "id": "PT-8-C3",
       "title": "Step 3",
       "done": true
      },
      {
       "id": "PT-8-C4",
       "title": "Step 4",
       "done": true
      },
      {
       "id": "PT-8-C5",
       "title": "Step 5",
       "done": false
      },
      {
       "id": "PT-8-C6",
       "title": "Step 6",
       "done": false
      }
     ],
     "notes": ""
    }
   ]
  },
  {
   "id": "PLAN-B",
   "name": "Example Retrofit",
   "account": "Northwind Example",
   "column": "next",
   "order": 0,
   "one_thing_next": "Review the design pack.",
   "buckets": [
    {
     "id": "RB1",
     "name": "Design"
    },
    {
     "id": "RB2",
     "name": "Install"
    }
   ],
   "tasks": [
    {
     "id": "PT-9",
     "title": "Pipe network design",
     "bucketId": "RB1",
     "assignees": [
      "Alex R."
     ],
     "status": "inProgress",
     "due": "2026-10-20",
     "priority": "medium",
     "labels": [],
     "account": null,
     "percent": 70,
     "start": "2026-10-05",
     "checklist": [],
     "notes": ""
    },
    {
     "id": "PT-10",
     "title": "Detector install",
     "bucketId": "RB2",
     "assignees": [],
     "status": "notStarted",
     "due": "2026-11-09",
     "priority": "medium",
     "labels": [],
     "account": null,
     "start": "2026-10-28",
     "percent": 0,
     "checklist": [],
     "notes": ""
    }
   ]
  },
  {
   "id": "PLAN-W2",
   "name": "Waiting two-day pack",
   "account": "Acme Fab",
   "column": "waiting",
   "order": 0,
   "waiting_since": "2026-10-17",
   "owner_or_waiting_on": "Jordan P.",
   "one_thing_next": "Wait for the two-day pack.",
   "buckets": [
    {
     "id": "WW2",
     "name": "Waiting on"
    }
   ],
   "tasks": [
    {
     "id": "PT-W2",
     "title": "Hold for the two-day reply",
     "bucketId": "WW2",
     "assignees": [
      "Jordan P."
     ],
     "status": "notStarted",
     "due": null,
     "priority": "medium",
     "labels": [],
     "account": "Acme Fab",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    }
   ]
  },
  {
   "id": "PLAN-W6",
   "name": "Waiting six-day pack",
   "account": "Northwind DC",
   "column": "waiting",
   "order": 1,
   "waiting_since": "2026-10-13",
   "owner_or_waiting_on": "Alex R.",
   "one_thing_next": "Wait for the six-day pack.",
   "buckets": [
    {
     "id": "WW6",
     "name": "Waiting on"
    }
   ],
   "tasks": [
    {
     "id": "PT-W6",
     "title": "Hold for the six-day reply",
     "bucketId": "WW6",
     "assignees": [
      "Alex R."
     ],
     "status": "notStarted",
     "due": "2026-11-20",
     "priority": "medium",
     "labels": [],
     "account": "Northwind DC",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    }
   ]
  },
  {
   "id": "PLAN-W10",
   "name": "Waiting ten-day pack",
   "account": "Contoso Labs",
   "column": "waiting",
   "order": 2,
   "waiting_since": "2026-10-09",
   "owner_or_waiting_on": "Priya M.",
   "one_thing_next": "Wait for the ten-day pack.",
   "buckets": [
    {
     "id": "WW10",
     "name": "Waiting on"
    }
   ],
   "tasks": [
    {
     "id": "PT-W10",
     "title": "Hold for the ten-day reply",
     "bucketId": "WW10",
     "assignees": [
      "Priya M."
     ],
     "status": "notStarted",
     "due": null,
     "priority": "medium",
     "labels": [],
     "account": "Contoso Labs",
     "percent": 0,
     "start": null,
     "checklist": [],
     "notes": ""
    }
   ]
  },
  {
   "id": "PLAN-BL",
   "name": "Backlog template pack",
   "account": "Internal",
   "column": "backlog",
   "order": 0,
   "buckets": [
    {
     "id": "BBL",
     "name": "To do"
    }
   ],
   "tasks": []
  },
  {
   "id": "PLAN-DN",
   "name": "Done trip booking",
   "account": "Internal",
   "column": "done",
   "order": 0,
   "buckets": [
    {
     "id": "BDN",
     "name": "To do"
    }
   ],
   "tasks": [
    {
     "id": "PT-DN",
     "title": "Book the example-city trip",
     "bucketId": "BDN",
     "assignees": [
      "Sam K."
     ],
     "status": "completed",
     "due": "2026-10-10",
     "priority": "medium",
     "labels": [],
     "account": "Internal",
     "percent": 100,
     "start": null,
     "checklist": [],
     "notes": "",
     "completedOn": "2026-10-10"
    }
   ]
  }
 ]
};
