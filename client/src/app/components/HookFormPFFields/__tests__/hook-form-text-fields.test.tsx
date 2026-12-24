import { yupResolver } from "@hookform/resolvers/yup";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import * as yup from "yup";

import { render, screen, waitFor } from "@app/test-config/test-utils";

import { HookFormPFTextArea, HookFormPFTextInput } from "..";

const schema = yup.object({ name: yup.string().required("Enter a name.") });

it.each([
  ["HookFormPFTextInput", HookFormPFTextInput],
  ["HookFormPFTextArea", HookFormPFTextArea],
])("%s is described by its error, which is announced", async (_name, Field) => {
  const Form = () => {
    const { control } = useForm({
      defaultValues: { name: "a" },
      resolver: yupResolver(schema),
      mode: "all",
    });
    return <Field control={control} name="name" label="Name" fieldId="name" />;
  };
  render(<Form />);
  const field = screen.getByRole("textbox", { name: "Name" });
  await userEvent.clear(field);
  await waitFor(() =>
    expect(field).toHaveAccessibleDescription(/Enter a name\./)
  );
  expect(
    screen.getByText("Enter a name.").closest("[aria-live=polite]")
  ).not.toBeNull();
});
