# Setting up Assessment Bot

This guide walks you through setting up Assessment Bot, a tool that streamlines the assessment of student work in Google Slides.

## Prerequisites

Before starting, ensure you have the following:

- **LLM provider API access:** The [service repository](https://github.com/h-arnold/AssessmentBot-LLM-Service) documents the provider, model, configuration, deployment, and data-retention details.
- **An Assessment Bot LLM Service API key:** You enter this key in Assessment Bot's backend
  settings. The service repository explains how to deploy the service and obtain a key.
- **A Google Workspace for Education account:** Ensure you have active Google Classrooms to pull your students' Google Slides documents from.

---

## Core Components

Understanding the system's components will help you see how it all fits together:

### Assessment Bot LLM Service

The [Assessment Bot LLM Service](https://github.com/h-arnold/AssessmentBot-LLM-Service) provides the LLM (Large Language Model) service for handling assessments. It interprets and marks student submissions.

### Assessment Records

Assessment data is stored in Drive-backed JsonDbApp collections, and you work with it through the Assessment Bot browser app.

---

## The Setup Process

Follow these steps to set up the system.

---

### Setting up the LLM Service

Deploy the LLM service using the
[deployment instructions](https://github.com/h-arnold/AssessmentBot-LLM-Service/blob/master/docs/deployment/docker.md)
in the Assessment Bot LLM Service repository.

---

### Setting up the Assessment Bot web app

This section is primarily for Heads of Department or administrators responsible for initial setup. Once configured, the system is straightforward for others to use.

1. **Configuring Assessment Bot.** This step links the web app to the LLM Service so the system knows where to send and receive data during assessments. Follow the [configuration guide](./configOptions.md) to set it up.
2. **Creating the Assessment Records.** This step creates the class records that store assessment data. Follow the [assessment records guide](./settingUpAssessmentRecords.md) to create them.
3. **Getting started with your first assessment.** Once setup is complete, follow the [assessment guide](../howTos/run-an-assessment/index.md) to run your first assessment. The [how-to index](../howTos/index.md) lists every guide.
