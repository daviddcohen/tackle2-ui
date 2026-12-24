import "@testing-library/jest-dom";
import { HttpResponse, http } from "msw/http";

import { NotificationsContext } from "@app/components/NotificationsContext";
import { withCapabilities } from "@app/test-config/capabilities";
import {
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { IdentityForm } from "..";

const mockAgentic = { enabled: true };
jest.mock("@app/Constants", () => ({
  ...jest.requireActual("@app/Constants"),
  get isAgenticEnabled() {
    return mockAgentic.enabled;
  },
}));

describe("Component: identity-form", () => {
  beforeEach(() =>
    server.use(
      http.get("http://localhost/hub/identities", () => {
        return HttpResponse.json([]);
      })
    )
  );

  const mockChangeValue = jest.fn();

  it("Display form on initial load", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);
    const identityNameInput = await screen.findByLabelText("Name *");
    expect(identityNameInput).toBeInTheDocument();

    const descriptionInput = await screen.findByLabelText("Description");
    expect(descriptionInput).toBeInTheDocument();

    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );
    expect(typeSelector).toBeInTheDocument();
  });

  it("Check dynamic form rendering - Source Control", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);
    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );
    fireEvent.click(typeSelector);

    const sourceControlOption = await screen.findByText("identityKind.source");
    await waitFor(() => fireEvent.click(sourceControlOption));

    const userCredentialsSelector = await screen.findByLabelText(
      "User credentials select dropdown toggle"
    );
    expect(userCredentialsSelector).toBeInTheDocument();

    // Check User credentials Username/Password
    fireEvent.click(userCredentialsSelector);
    const userPassOption = await screen.findByText("Username/Password");
    fireEvent.click(userPassOption);

    const userInput = await screen.findByLabelText("Username *");
    expect(userInput).toBeInTheDocument();

    const passwordInput = await screen.findByLabelText("Password *");
    expect(passwordInput).toBeInTheDocument();

    // Check User credentials Source Private Key/Passphrase
    fireEvent.click(userCredentialsSelector);
    const sourceOption = await screen.findByText(
      "Source Private Key/Passphrase"
    );
    fireEvent.click(sourceOption);

    const credentialKeyFileUpload = await screen.findByLabelText(
      "Upload your [SCM Private Key] file or paste its contents below. *"
    );
    expect(credentialKeyFileUpload).toBeInTheDocument();

    const credentialKeyPassphrase = await screen.findByLabelText(
      "Private Key Passphrase"
    );
    expect(credentialKeyPassphrase).toBeInTheDocument();
  });

  it("Check dynamic form rendering - Maven Settings File", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);
    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );
    fireEvent.click(typeSelector);

    const mavenSettingsOption = await screen.findByText("identityKind.maven");
    fireEvent.click(mavenSettingsOption);

    const mavenSettingsUpload = await screen.findByLabelText(
      "Upload your Settings file or paste its contents below. *"
    );
    expect(mavenSettingsUpload).toBeInTheDocument();
  });

  it("Check dynamic form rendering - Proxy", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);
    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );
    fireEvent.click(typeSelector);

    const proxyOption = await screen.findByText("identityKind.proxy");

    fireEvent.click(proxyOption);

    const proxyUserInput = await screen.findByLabelText("Username *");
    expect(proxyUserInput).toBeInTheDocument();

    const proxyPasswordInput = await screen.findByLabelText("Password");
    expect(proxyPasswordInput).toBeInTheDocument();
  });

  it("Identity form validation test - Source Control / username/password", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);

    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );
    fireEvent.click(typeSelector);

    const sourceControlOption = await screen.findByText("identityKind.source");
    fireEvent.click(sourceControlOption);

    const userCredentialsSelector = await screen.findByLabelText(
      "User credentials select dropdown toggle"
    );
    fireEvent.click(userCredentialsSelector);

    const userPassOption = await screen.findByText("Username/Password");
    fireEvent.click(userPassOption);

    const nameInput = await screen.findByLabelText("Name *");
    const userInput = await screen.findByLabelText("Username *");
    const passwordInput = await screen.findByLabelText("Password *");
    const createButton = await screen.findByRole("button", { name: /submit/i });

    expect(createButton).not.toBeEnabled();

    // fill out the form
    await waitFor(
      () => {
        fireEvent.change(nameInput, {
          target: { value: "identity-name" },
        });

        fireEvent.change(userInput, {
          target: { value: "username" },
        });

        fireEvent.change(passwordInput, {
          target: { value: "password" },
        });
      },
      {
        timeout: 3000,
      }
    );

    // verify field contents have enabled the create button
    expect(nameInput).toHaveValue("identity-name");
    expect(userInput).toHaveValue("username");
    expect(passwordInput).toHaveValue("password");
    await waitFor(() => expect(createButton).toBeEnabled());

    // focus off password then focus back on should 1. clear the password and 2. disable the create button
    await waitFor(() => {
      fireEvent.focus(createButton);
      fireEvent.focus(passwordInput);
    });

    expect(passwordInput).toHaveValue("");
    expect(createButton).toBeDisabled();
  });

  it("Identity form validation test - source - key upload", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);

    const identityNameInput = await screen.findByLabelText("Name *");

    fireEvent.change(identityNameInput, {
      target: { value: "identity-name" },
    });

    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );

    fireEvent.click(typeSelector);

    const sourceControlOption = await screen.findByText("identityKind.source");

    fireEvent.click(sourceControlOption);

    const userCredentialsSelector = await screen.findByLabelText(
      "User credentials select dropdown toggle"
    );

    fireEvent.click(userCredentialsSelector);

    const keyOption = await screen.findByText("Source Private Key/Passphrase");

    fireEvent.click(keyOption);

    const keyUpload = await screen.findByLabelText(
      "Upload your [SCM Private Key] file or paste its contents below. *"
    );

    //TODO:
    // Unable to test file upload due to lack of ID in PF code.
    //We need an ID field for the input with type=file for the drop event to work

    await waitFor(
      () =>
        fireEvent.change(keyUpload, {
          target: { value: "test-key-contents" },
        }),

      {
        timeout: 3000,
      }
    );

    expect(screen.getByText("test-key-contents")).toBeInTheDocument();

    const createButton = screen.getByRole("button", { name: /submit/i });

    expect(createButton).toBeEnabled();
  });

  it("Identity form validation test - maven", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);

    const identityNameInput = await screen.findByLabelText("Name *");

    fireEvent.change(identityNameInput, {
      target: { value: "identity-name" },
    });

    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );

    fireEvent.click(typeSelector);

    const mavenOption = await screen.findByText("identityKind.maven");

    fireEvent.click(mavenOption);

    const mavenUpload = await screen.findByLabelText(
      "Upload your Settings file or paste its contents below. *"
    );

    // TODO:
    // Unable to test file upload due to lack of ID in PF code.
    // We need an ID field for the input with type=file for the drop event to work
    const testSettingsFile = `

<?xml version="1.0" encoding="UTF-8"?>
<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://maven.apache.org/SETTINGS/1.2.0 http://maven.apache.org/xsd/settings-1.2.0.xsd">
  <profiles>
    <profile>
      <id>github</id>
    </profile>
  </profiles>
</settings>

`.trim();

    await waitFor(
      () =>
        fireEvent.change(mavenUpload, {
          target: { value: testSettingsFile },
        }),
      {
        timeout: 3000,
      }
    );

    const createButton = screen.getByRole("button", { name: /submit/i });

    await waitFor(() => expect(createButton).toBeEnabled());
  });

  it("Identity form validation test - proxy", async () => {
    render(<IdentityForm onClose={mockChangeValue} />);

    const identityNameInput = await screen.findByLabelText("Name *");

    fireEvent.change(identityNameInput, {
      target: { value: "identity-name" },
    });

    const typeSelector = await screen.findByLabelText(
      "Type select dropdown toggle"
    );

    fireEvent.click(typeSelector);

    const proxyOption = await screen.findByText("identityKind.proxy");

    fireEvent.click(proxyOption);

    const proxyUserInput = await screen.findByLabelText("Username *");
    await waitFor(
      () => {
        fireEvent.change(proxyUserInput, {
          target: { value: "username" },
        });
      },
      {
        timeout: 3000,
      }
    );

    const proxyPasswordInput = await screen.findByLabelText("Password");

    await waitFor(
      () => {
        fireEvent.change(proxyPasswordInput, {
          target: { value: "password" },
        });
      },
      {
        timeout: 3000,
      }
    );

    const createButton = screen.getByRole("button", { name: /submit/i });

    await waitFor(() => expect(createButton).toBeEnabled());

    // focus off password then focus back on should 1. clear the password and 2. disable the create button
    await waitFor(() => {
      fireEvent.focus(createButton);
      fireEvent.focus(proxyPasswordInput);
    });

    expect(proxyPasswordInput).toHaveValue("");
    expect(createButton).toBeDisabled();
  });

  it("does not call onClose when the save is answered after the form is gone", async () => {
    const answers: (() => void)[] = [];
    server.use(
      http.put("http://localhost/hub/identities/1", async () => {
        await new Promise<void>((resolve) => answers.push(resolve));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const onClose = jest.fn();
    const notifications = createMockNotifications();
    const { unmount } = render(
      <NotificationsContext.Provider value={notifications}>
        <IdentityForm
          identity={{ id: 1, name: "Jira token", kind: "bearer", key: "key" }}
          onClose={onClose}
        />
      </NotificationsContext.Provider>
    );
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Edited" },
    });
    const save = screen.getByRole("button", { name: "submit" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(save).toBeDisabled();

    unmount();
    answers[0]();
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalled()
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  // Model provider credentials the Hub does not define yet (`providers`).
  describe("model provider kinds", () => {
    afterEach(() => {
      mockAgentic.enabled = true;
    });

    const openTypes = async () => {
      fireEvent.click(
        await screen.findByLabelText("Type select dropdown toggle")
      );
    };

    /** The identities the form creates. */
    const recordCreates = () => {
      const created: unknown[] = [];
      server.use(
        http.post("http://localhost/hub/identities", async ({ request }) => {
          const body = (await request.json()) as object;
          created.push(body);
          return HttpResponse.json({ id: 99, ...body }, { status: 201 });
        })
      );
      return created;
    };

    it.each([
      ["providers off", () => withCapabilities({ providers: false })],
      ["the agentic UI off", () => (mockAgentic.enabled = false)],
    ])("offers neither kind with %s", async (_what, turnOff) => {
      turnOff();
      render(<IdentityForm onClose={mockChangeValue} />);
      await openTypes();
      expect(
        await screen.findByText("identityKind.bearer")
      ).toBeInTheDocument();
      expect(
        screen.queryByText(
          "agentic.provider.credentialKinds.gcp-service-account"
        )
      ).toBeNull();
      expect(
        screen.queryByText("agentic.provider.credentialKinds.aws-access-key")
      ).toBeNull();
    });

    it("creates a Google Cloud service account from its key file", async () => {
      const created = recordCreates();
      const onClose = jest.fn();
      render(<IdentityForm onClose={onClose} />);
      fireEvent.change(await screen.findByLabelText("Name *"), {
        target: { value: "Vertex AI key" },
      });
      await openTypes();
      fireEvent.click(
        await screen.findByText(
          "agentic.provider.credentialKinds.gcp-service-account"
        )
      );
      const keyUpload = await screen.findByLabelText(
        "agentic.provider.credentialFields.serviceAccountKey *"
      );
      const submit = screen.getByRole("button", { name: /submit/i });
      await waitFor(() => expect(submit).toBeDisabled());
      fireEvent.change(keyUpload, {
        target: { value: '{"type": "service_account"}' },
      });
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      await waitFor(() => expect(created).toHaveLength(1));
      expect(created[0]).toMatchObject({
        kind: "gcp-service-account",
        name: "Vertex AI key",
        key: '{"type": "service_account"}',
        user: "",
        password: "",
      });
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it("creates an AWS access key from its ID and secret", async () => {
      const created = recordCreates();
      render(<IdentityForm onClose={mockChangeValue} />);
      fireEvent.change(await screen.findByLabelText("Name *"), {
        target: { value: "Bedrock key" },
      });
      await openTypes();
      fireEvent.click(
        await screen.findByText(
          "agentic.provider.credentialKinds.aws-access-key"
        )
      );
      const submit = screen.getByRole("button", { name: /submit/i });
      fireEvent.change(
        await screen.findByLabelText(
          "agentic.provider.credentialFields.accessKeyId *"
        ),
        { target: { value: "AKIAEXAMPLE" } }
      );
      await waitFor(() => expect(submit).toBeDisabled());
      fireEvent.change(
        screen.getByLabelText(
          "agentic.provider.credentialFields.secretAccessKey *"
        ),
        { target: { value: "secret" } }
      );
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      await waitFor(() => expect(created).toHaveLength(1));
      expect(created[0]).toMatchObject({
        kind: "aws-access-key",
        name: "Bedrock key",
        user: "AKIAEXAMPLE",
        password: "secret",
        key: "",
      });
    });
  });
});
