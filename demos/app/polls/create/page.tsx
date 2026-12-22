'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tour } from '@/components/guidance/tour';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from "@/components/ui/use-toast";
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { format, addDays } from 'date-fns';
import { CalendarIcon, Plus, Trash2, Check, Loader2, X, Vote } from 'lucide-react';
import { PollType, PollStatus, CreatePollInput } from '@/types/polls';
import { usePollContext } from '@/contexts/PollContext';
import Link from 'next/link';
import { Callout } from '@/components/ds/callout';

const POLL_TYPES = [
  { value: PollType.SINGLE_CHOICE, label: 'Single Choice' },
  { value: PollType.MULTIPLE_CHOICE, label: 'Multiple Choice' },
  { value: PollType.RANKED_CHOICE, label: 'Ranked Choice' },
];

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

const formSchema = z.object({
  title: z.string().min(5, 'Title must be at least 5 characters').max(200, 'Title must be less than 200 characters'),
  description: z
    .string()
    .min(10, 'Description must be at least 10 characters')
    .optional()
    .or(z.literal('')),
  type: z.nativeEnum(PollType, {
    error: 'Please select a poll type',
  }),
  isPublic: z.boolean().default(true),
  startDate: z.date().optional(),
  endDate: z.date().optional(),
  minSelections: z.number().int().min(1).default(1),
  maxSelections: z.number().int().min(1).default(1),
  options: z.array(
    z.object({
      id: z.string().optional(),
      text: z.string().min(1, 'Option text is required'),
      description: z.string().optional(),
      imageUrl: z.string().optional(),
    })
  ).min(2, 'At least two options are required'),
  tags: z.array(z.string()).default([]),
});

type FormValues = z.infer<typeof formSchema>;

export default function CreatePollPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { createPoll } = usePollContext();
  const searchParams = useSearchParams();
  const communityId = searchParams?.get('communityId') || null;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [isEndDateEnabled, setIsEndDateEnabled] = useState(false);
  const [isStartDateEnabled, setIsStartDateEnabled] = useState(false);
  
  const form = useForm<z.input<typeof formSchema>, unknown, FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      description: '',
      type: PollType.SINGLE_CHOICE,
      isPublic: true,
      minSelections: 1,
      maxSelections: 1,
      options: [
        { text: '', description: '' },
        { text: '', description: '' },
      ],
      tags: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'options',
  });

  const watchPollType = form.watch('type');
  const watchMinSelections = form.watch('minSelections') ?? 1;
  const watchMaxSelections = form.watch('maxSelections') ?? 1;
  const watchOptions = form.watch('options');
  const watchTags = form.watch('tags') ?? [];
  const [isLoading, setIsLoading] = useState(false);

  // Update maxSelections when minSelections changes to ensure it's not less than minSelections
  useEffect(() => {
    if (watchMinSelections > watchMaxSelections) {
      form.setValue('maxSelections', watchMinSelections);
    }
  }, [watchMinSelections, watchMaxSelections, form]);

  // Update maxSelections when poll type changes
  useEffect(() => {
    if (watchPollType === PollType.SINGLE_CHOICE) {
      form.setValue('minSelections', 1);
      form.setValue('maxSelections', 1);
    } else if (watchPollType === PollType.MULTIPLE_CHOICE || watchPollType === PollType.RANKED_CHOICE) {
      form.setValue('minSelections', 1);
      form.setValue('maxSelections', 2);
    }
  }, [watchPollType, form]);

  const addOption = () => {
    if (fields.length < MAX_OPTIONS) {
      append({ text: '', description: '' });
    } else {
      toast({
        title: 'Maximum options reached',
        description: `You can only add up to ${MAX_OPTIONS} options`,
        variant: 'destructive',
      });
    }
  };

  const removeOption = (index: number) => {
    if (fields.length > MIN_OPTIONS) {
      remove(index);
    } else {
      toast({
        title: 'Error',
        description: `You must have at least ${MIN_OPTIONS} options`,
        variant: 'destructive',
      });
    }
  };

  const addTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tagInput.trim() !== '') {
      e.preventDefault();
      if (!watchTags.includes(tagInput.trim())) {
        form.setValue('tags', [...watchTags, tagInput.trim()]);
        setTagInput('');
      } else {
        toast({
          title: 'Tag already exists',
          description: 'This tag has already been added to the poll',
          variant: 'destructive',
        });
      }
    }
  };

  const removeTag = (index: number) => {
    const newTags = [...watchTags];
    newTags.splice(index, 1);
    form.setValue('tags', newTags);
  };

  const onSubmit = async (data: FormValues) => {
    if (isLoading) return;
    
    try {
      setIsLoading(true);
      
      // Map the form onto the fields POST /api/polls actually accepts.
      // Polls publish immediately so members can vote right away.
      const pollData = {
        title: data.title,
        description: data.description,
        type: data.type,
        status: 'PUBLISHED',
        isPublic: data.isPublic,
        startDate: isStartDateEnabled && data.startDate ? data.startDate.toISOString() : null,
        endDate: isStartDateEnabled && data.endDate ? data.endDate.toISOString() : null,
        minSelections: data.minSelections ?? 1,
        maxSelections: data.maxSelections ?? 1,
        tags: data.tags ?? [],
        communityId,
        options: data.options.map((option) => ({
          text: option.text,
          // Empty strings fail the API's validators — omit them instead.
          ...(option.description ? { description: option.description } : {}),
          ...(option.imageUrl ? { imageUrl: option.imageUrl } : {}),
        })),
      } as unknown as CreatePollInput;
      
      // Create the poll
      const newPoll = await createPoll(pollData);
      
      toast({
        title: 'Poll created',
        description: 'Your poll has been created successfully',
      });
      
      // Redirect to the poll page
      router.push(`/polls/${newPoll.id}`);
    } catch (error) {
      console.error('Failed to create poll:', error);
      toast({
        title: 'Error',
        description:
          error instanceof Error ? error.message : 'Failed to create poll. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl flex items-center">
              <Vote className="h-6 w-6 mr-2" />
              Create New Poll
            </CardTitle>
            <CardDescription>
              Create a poll to gather opinions from your community
            </CardDescription>
          </CardHeader>
          {!communityId && (
            <CardContent>
              <Callout tone="info" title="Polls belong to a community">
                Its members are the people who can vote. Open one of <Link href="/communities">your communities</Link> and choose New poll there.
              </Callout>
            </CardContent>
          )}
          
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <CardContent className="space-y-6 pt-6">
                {/* Poll Title */}
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Poll Question</FormLabel>
                      <FormControl>
                        <Input data-tour="poll-question" 
                          placeholder="Enter your poll question" 
                          {...field} 
                          disabled={isLoading} 
                        />
                      </FormControl>
                      <FormDescription>
                        This is the main question that people will vote on
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Poll Description */}
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description (Optional)</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Add more details about your poll"
                          className="min-h-[100px]"
                          {...field}
                          disabled={isLoading}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Poll Type */}
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Poll Type</FormLabel>
                      <Select 
                        onValueChange={field.onChange} 
                        defaultValue={field.value}
                        disabled={isLoading}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a poll type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {POLL_TYPES.map((type) => (
                            <SelectItem key={type.value} value={type.value}>
                              {type.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        {watchPollType === PollType.SINGLE_CHOICE && 'Users can select only one option'}
                        {watchPollType === PollType.MULTIPLE_CHOICE && 'Users can select multiple options'}
                        {watchPollType === PollType.RANKED_CHOICE && 'Users can rank options in order of preference'}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Poll Options */}
                <div data-tour="poll-options">
                  <div className="flex items-center justify-between mb-2">
                    <FormLabel>Options</FormLabel>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addOption}
                      disabled={fields.length >= MAX_OPTIONS || isLoading}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Add Option
                    </Button>
                  </div>
                  
                  <div className="space-y-3">
                    {fields.map((fieldItem, index) => (
                      <div key={fieldItem.id} className="flex items-start space-x-2">
                        <div className="flex-1 space-y-1">
                          <FormField
                            control={form.control}
                            name={`options.${index}.text`}
                            render={({ field }) => (
                              <FormItem>
                                <FormControl>
                                  <Input 
                                    placeholder={`Option ${index + 1}`} 
                                    {...field} 
                                    disabled={isLoading}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name={`options.${index}.description`}
                            render={({ field }) => (
                              <FormItem>
                                <FormControl>
                                  <Input 
                                    placeholder="Description (optional)" 
                                    {...field} 
                                    disabled={isLoading}
                                    className="text-sm"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeOption(index)}
                          disabled={fields.length <= MIN_OPTIONS || isLoading}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                  
                  <FormDescription className="mt-2">
                    {fields.length < MIN_OPTIONS 
                      ? `Add at least ${MIN_OPTIONS - fields.length} more option(s)`
                      : fields.length >= MAX_OPTIONS
                        ? `Maximum ${MAX_OPTIONS} options allowed`
                        : `You can add up to ${MAX_OPTIONS - fields.length} more option(s)`}
                  </FormDescription>
                </div>

                {/* Selection Settings */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="minSelections"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Minimum Selections</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            min={1} 
                            max={watchPollType === PollType.SINGLE_CHOICE ? 1 : watchOptions.length}
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                            disabled={isLoading || watchPollType === PollType.SINGLE_CHOICE}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  
                  <FormField
                    control={form.control}
                    name="maxSelections"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Maximum Selections</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            min={1} 
                            max={watchOptions.length}
                            {...field} 
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                            disabled={isLoading || watchPollType === PollType.SINGLE_CHOICE}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Poll Settings */}
                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="isPublic"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">
                            Public Poll
                          </FormLabel>
                          <FormDescription>
                            Anyone can see this poll; only signed-in people can vote
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isLoading}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                </div>

                {/* Schedule Poll */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-medium">Schedule Poll</h4>
                      <p className="text-sm text-muted-foreground">
                        Set start and end dates for your poll
                      </p>
                    </div>
                    <Switch 
                      checked={isStartDateEnabled}
                      onCheckedChange={setIsStartDateEnabled}
                      disabled={isLoading}
                    />
                  </div>

                  {isStartDateEnabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="startDate"
                        render={({ field }) => (
                          <FormItem className="flex flex-col">
                            <FormLabel>Start Date</FormLabel>
                            <Popover>
                              <PopoverTrigger asChild>
                                <FormControl>
                                  <Button
                                    variant="outline"
                                    className={cn(
                                      "pl-3 text-left font-normal",
                                      !field.value && "text-muted-foreground"
                                    )}
                                    disabled={isLoading}
                                  >
                                    {field.value ? (
                                      format(field.value, "PPP")
                                    ) : (
                                      <span>Pick a start date</span>
                                    )}
                                    <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                  </Button>
                                </FormControl>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0" align="start">
                                <Calendar
                                  mode="single"
                                  selected={field.value}
                                  onSelect={field.onChange}
                                  disabled={(date) => {
                                    const endDate = form.getValues('endDate');
                                    return date < new Date() ||
                                      Boolean(isEndDateEnabled && endDate && date > endDate);
                                  }}
                                  initialFocus
                                />
                              </PopoverContent>
                            </Popover>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="endDate"
                        render={({ field }) => (
                          <FormItem className="flex flex-col">
                            <FormLabel>End Date</FormLabel>
                            <Popover>
                              <PopoverTrigger asChild>
                                <FormControl>
                                  <Button
                                    variant="outline"
                                    className={cn(
                                      "pl-3 text-left font-normal",
                                      !field.value && "text-muted-foreground"
                                    )}
                                    disabled={isLoading || !isStartDateEnabled}
                                  >
                                    {field.value ? (
                                      format(field.value, "PPP")
                                    ) : (
                                      <span>Pick an end date</span>
                                    )}
                                    <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                  </Button>
                                </FormControl>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0" align="start">
                                <Calendar
                                  mode="single"
                                  selected={field.value}
                                  onSelect={field.onChange}
                                  disabled={(date) => {
                                    const startDate = form.getValues('startDate');
                                    return date < new Date() ||
                                      Boolean(startDate && date < startDate) ||
                                      date > addDays(new Date(), 365);
                                  }}
                                  initialFocus
                                />
                              </PopoverContent>
                            </Popover>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  )}
                </div>

                {/* Tags */}
                <div>
                  <FormLabel>Tags (Optional)</FormLabel>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {watchTags.map((tag, index) => (
                      <div 
                        key={index}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => removeTag(index)}
                          className="ml-1.5 flex-shrink-0 text-primary/50 hover:text-primary"
                          disabled={isLoading}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex space-x-2">
                    <Input
                      placeholder="Add a tag and press Enter"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={addTag}
                      disabled={isLoading || watchTags.length >= 5}
                      className="flex-1"
                    />
                  </div>
                  <FormDescription>
                    Add up to 5 tags to help categorize your poll
                  </FormDescription>
                </div>
              </CardContent>

              <Tour id="poll" />
              <CardFooter className="flex justify-end space-x-4">
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => router.back()}
                  disabled={isLoading}
                >
                  Cancel
                </Button>
                <Button 
                  data-tour="poll-submit" type="submit" 
                  disabled={!communityId || isLoading || form.formState.isSubmitting}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    'Create Poll'
                  )}
                </Button>
              </CardFooter>
            </form>
          </Form>
        </Card>
      </motion.div>
    </div>
  );
}
