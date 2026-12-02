; =============================================================================
;   modem.asm - calling the HexFleet line through a Hayes modem
; =============================================================================
;   A modem on the serial port takes the other machine's place on the cable. The
;   cart wakes it with ATE0V1 (no echo, answers in words) and dials ATDT and the
;   number: for a WiFi modem or tcpser that's a host and a port, the HexFleet
;   line's to begin with (server/server.mjs). The line pairs two callers and
;   passes their bytes between them, so once the modem says CONNECT the game
;   goes on as over a cable (link.asm). A modem that doesn't answer may still be
;   online from before: the escape, +++ with a second's quiet either side,
;   brings it back, and ATH hangs it up.
;
;   The modem's answers come in as lines of text among the frames, and only its
;   words are looked for. BUSY, NO CARRIER and the rest end the call with a
;   message; the line says BUSY too, and hangs up, while both its places are
;   taken. Leaving hangs up: DTR drops for a modem that watches it, then +++ and
;   ATH for one that doesn't.
;
;   The number is typed on the keyboard on the title screen, and saved with the
;   high scores (scores.asm). Left empty it's the HexFleet line's.
; =============================================================================

.segment "BANK00"

DS_PROBE      = 0                  ; DIAL_STEP: is a modem there?
DS_ESCAPE     = 1                  ; the quiet after +++, for one that's online
DS_DIAL       = 2                  ; dialling
DS_ONLINE     = 3                  ; the call is up

RC_OK         = 1                  ; the modem's answers
RC_CONNECT    = 2
RC_BUSY       = 3
RC_NOCARRIER  = 4
RC_NOANSWER   = 5
RC_NODIAL     = 6
RC_ERROR      = 7

PROBE_WAIT    = 120                ; frames for an answer to ATE0V1
GUARD_WAIT    = 75                 ; the quiet either side of +++: over a second
DIAL_WAIT     = 3600               ; a minute for the call to go through
DLINE_MAX     = 15

TxtDial:       .asciiz "DIAL"
TxtNumber:     .asciiz "NUMBER"
TxtDialing:    .asciiz "DIALING"
TxtConnected:  .asciiz "CONNECTED"
TxtHangingUp:  .asciiz "HANGING UP"
TxtNoModem:    .asciiz "NO MODEM"
TxtNoCarrier:  .asciiz "NO CARRIER"
TxtLineBusy:   .asciiz "LINE BUSY"
TxtNoAnswer:   .asciiz "NO ANSWER"
TxtNoDialTone: .asciiz "NO DIALTONE"
TxtDialError:  .asciiz "DIAL ERROR"
TxtTypeKeys:   .asciiz "LT/RT: TYPE"
TxtEnterDone:  .asciiz "ENTER: DONE"
TxtProbe:      .byte $0D, "ATE0V1", $0D, 0
TxtEscape:     .asciiz "+++"
TxtHangUp:     .byte "ATH", $0D, 0
TxtAtdt:       .asciiz "ATDT"
TxtHexFleetLine:
  .asciiz "HEXFLEET.INFINITETOKEN.COM:6502"
.assert * - TxtHexFleetLine <= NUM_SIZE, error, "the HexFleet line's number is too long"

; The modem's answers: each a code and the words a line starts with.
Answers:
  .byte RC_OK, "OK", 0
  .byte RC_CONNECT, "CONNECT", 0
  .byte RC_BUSY, "BUSY", 0
  .byte RC_NOCARRIER, "NO CARRIER", 0
  .byte RC_NOANSWER, "NO ANSWER", 0
  .byte RC_NODIAL, "NO DIAL", 0
  .byte RC_ERROR, "ERROR", 0
  .byte 0

; What each answer to the dialling means: a message, or 0 to wait on.
AnswerTexts:
  .word 0, 0, 0, TxtLineBusy, TxtNoCarrier, TxtNoAnswer, TxtNoDialTone, TxtDialError

; --- Calling ---

EnterDial:
  lda HW_PRESENT
  and #HW_SC
  bne @card
  ldx #<TxtNoSerial
  ldy #>TxtNoSerial
  jmp LinkFail
@card:
  jsr LinkOn
  lda #1
  sta DIAL_ON
  stz DLINE_N
  stz DIAL_TRY
  lda #ST_DIAL
  sta STATE
  jsr ClearMessages
  lda #INK_WHITE
  sta TXT_INK
  lda #ROW_MSG1
  ldx #<TxtDialing
  ldy #>TxtDialing
  jsr Print
  lda #INK_GRAY
  sta TXT_INK
  lda #ROW_MSG2
  jsr DrawNumber
  jsr PrintQuit
  lda #DS_PROBE
  ldx #PROBE_WAIT
  jsr DialStep
  ldx #<TxtProbe
  ldy #>TxtProbe
  jmp SendText

; DialStep - on to step A, with X frames for it.
DialStep:
  sta DIAL_STEP
  stx DIAL_T
  stz DIAL_T+1
  stz DIAL_HEARD
  rts

; SendDial - a modem is there: dial the number.
SendDial:
  lda #DS_DIAL
  ldx #<DIAL_WAIT
  jsr DialStep
  lda #>DIAL_WAIT
  sta DIAL_T+1
  lda #1
  sta DIAL_CALL
  ldx #<TxtAtdt
  ldy #>TxtAtdt
  jsr SendText
  ldx #<DIAL_NUM
  ldy #>DIAL_NUM
  jsr SendText
  lda #$0D
  jmp SendByte

; SendText - the string X (low), Y (high) out of the serial port.
SendText:
  stx TXT_PTR
  sty TXT_PTR+1
  ldy #0
@char:
  lda (TXT_PTR),y
  beq @done
  jsr SendByte
  iny
  bra @char
@done:
  rts

DialFrame:
  jsr DialPoll
  lda EV_SWAP
  beq @going
  lda DIAL_STEP
  cmp #DS_DIAL
  bne @leave
  lda #$0D                         ; any key stops a modem dialling
  jsr SendByte
@leave:
  jmp EnterTitle
@going:
  lda DIAL_HEARD
  beq @timer
  ldx DIAL_STEP
  cpx #DS_DIAL
  beq @dialing
  cpx #DS_ESCAPE
  beq @timer                       ; the OK to +++ answers nothing asked
  cmp #RC_OK                       ; OK, or ERROR, means a modem's there
  beq @present
  cmp #RC_ERROR
  bne @timer
@present:
  jmp SendDial
@dialing:
  cmp #RC_CONNECT
  beq @connected
  asl a
  tay
  ldx AnswerTexts,y
  lda AnswerTexts+1,y
  beq @timer                       ; nothing yet
  tay
  stz DIAL_CALL                    ; the modem has put the phone down
  jmp LinkFail
@connected:
  lda #DS_ONLINE
  sta DIAL_STEP
  ldx #<TxtConnected
  ldy #>TxtConnected
  jmp LinkLooking
@timer:
  stz DIAL_HEARD
  lda DIAL_T
  bne @tick
  lda DIAL_T+1
  beq @expired
  dec DIAL_T+1
@tick:
  dec DIAL_T
  rts
@expired:
  lda DIAL_STEP
  cmp #DS_ESCAPE
  beq @escaped
  cmp #DS_DIAL
  beq @noAnswer
  lda DIAL_TRY                     ; nothing: it may still be online
  bne @noModem
  inc DIAL_TRY
  lda #DS_ESCAPE
  ldx #GUARD_WAIT
  jsr DialStep
  ldx #<TxtEscape
  ldy #>TxtEscape
  jmp SendText
@escaped:
  lda #DS_PROBE                    ; its OK does for the probe's
  ldx #PROBE_WAIT
  jsr DialStep
  ldx #<TxtHangUp
  ldy #>TxtHangUp
  jmp SendText
@noModem:
  ldx #<TxtNoModem
  ldy #>TxtNoModem
  jmp LinkFail
@noAnswer:
  ldx #<TxtNoAnswer
  ldy #>TxtNoAnswer
  jmp LinkFail

; HangUp - put the phone down: DTR off for a moment, for a modem that hangs up on
; that, then +++ and ATH for one that doesn't.
HangUp:
  lda #INK_GRAY
  sta TXT_INK
  lda #ROW_MSG6
  ldx #<TxtHangingUp
  ldy #>TxtHangingUp
  jsr Print
  lda SC_CMD
  pha
  and #$FE                         ; DTR off
  sta SC_CMD
  lda #20
  jsr WaitFrames
  pla
  sta SC_CMD
  lda #GUARD_WAIT
  jsr WaitFrames
  ldx #<TxtEscape
  ldy #>TxtEscape
  jsr SendText
  lda #GUARD_WAIT
  jsr WaitFrames
  ldx #<TxtHangUp
  ldy #>TxtHangUp
  jsr SendText
  lda #20
  jsr WaitFrames
  stz DIAL_CALL
  rts

; --- The modem's answers ---

; DialPoll - what the modem has said, up to its first answer: what comes after
; CONNECT is the link's.
DialPoll:
  lda DIAL_HEARD
  bne @done
  ldx RX_TAIL
  cpx RX_HEAD
  beq @done
  lda RX_BUF,x
  inc RX_TAIL
  jsr DialByte
  bra DialPoll
@done:
  rts

; DialByte - byte A from the modem, gathered into lines of text. A line with
; anything but text in it (a frame) is let go.
DialByte:
  cmp #$0D
  beq @end
  cmp #$0A
  beq @end
  ldx DLINE_N
  bmi @done                        ; not text: let go to the end of the line
  cmp #' '
  bcc @junk
  cmp #$7F
  bcs @junk
  cpx #DLINE_MAX
  bcs @junk
  sta DLINE,x
  stz DLINE+1,x
  inc DLINE_N
@done:
  rts
@junk:
  lda #$FF
  sta DLINE_N
  rts
@end:
  lda DLINE_N
  stz DLINE_N
  beq @done
  bmi @done
  ; falls through

; DialLine - a whole line has come: what the modem said, if it was an answer.
; Calling, it's kept for DialFrame. Online, only a dropped call and a busy line
; matter.
DialLine:
  jsr MatchLine
  beq @done
  ldx DIAL_STEP
  cpx #DS_ONLINE
  beq @online
  sta DIAL_HEARD
@done:
  rts
@online:
  cmp #RC_NOCARRIER
  bne @busy
  stz DIAL_CALL
  lda #BAD_CARRIER
  bra @bad
@busy:
  cmp #RC_BUSY
  bne @done
  lda #BAD_BUSY
@bad:
  ldx LINK_BAD
  bne @done                        ; the first reason stands
  sta LINK_BAD
  rts

; MatchLine - A = the answer the line in DLINE starts with (RC_*), or 0. A modem
; that answers in numbers says 0 for OK.
MatchLine:
  lda DLINE
  cmp #'0'
  bne @words
  lda DLINE+1
  bne @words
  lda #RC_OK
  rts
@words:
  ldx #0
@answer:
  lda Answers,x
  beq @done                        ; none of them
  sta T2
  inx
  ldy #0
@char:
  lda Answers,x
  beq @found                       ; all its words are there
  cmp DLINE,y
  bne @skip
  inx
  iny
  bra @char
@skip:
  inx
  lda Answers,x
  bne @skip
  inx
  bra @answer
@found:
  lda T2
@done:
  rts

; --- The number ---

; DefaultNumber - an empty number is the HexFleet line's.
DefaultNumber:
  lda DIAL_NUM
  bne @done
  ldx #0
@copy:
  lda TxtHexFleetLine,x
  sta DIAL_NUM,x
  beq @done
  inx
  bra @copy
@done:
  rts

; NumberLength - X = the characters in the number.
NumberLength:
  ldx #$FF
@count:
  inx
  lda DIAL_NUM,x
  bne @count
  rts

; DrawNumberRow - the title, calling out: the third seat's row is the number to
; call, and the fourth's is empty.
DrawNumberRow:
  lda MN_I
  cmp #2
  beq @number
  lda #ROW_SEATS + 3
  jmp PanelClear
@number:
  lda #INK_WHITE
  sta TXT_INK
  jsr LineStart
  lda #' '
  jsr LineChar
  lda #IT_NUMBER
  jsr Marked
  jsr LineChar
  ldx #<TxtNumber
  ldy #>TxtNumber
  jsr LineStr
  lda #ROW_SEATS + 2
  jmp LineShow

; DrawNumberTip - the title: the number in full where a ship's tip goes, and how
; to change it.
DrawNumberTip:
  lda #INK_WHITE
  sta TXT_INK
  lda #ROW_TIP0
  jsr DrawNumber
  lda #INK_GRAY
  sta TXT_INK
  ldx #<TxtTypeKeys
  ldy #>TxtTypeKeys
  lda STATE
  cmp #ST_EDIT
  bne @help
  ldx #<TxtEnterDone
  ldy #>TxtEnterDone
@help:
  lda #ROW_TIP3
  jmp Print

; DrawNumber - the number on three rows from row A, a row's width on each, with
; a cursor after it while it's being typed.
DrawNumber:
  sta NUM_ROW
  clc
  adc #3
  sta NUM_END
  stz NUM_I
  stz T2                           ; the cursor is still to come
@row:
  jsr LineStart
  ldy NUM_I
  ldx #PANEL_W
@char:
  lda DIAL_NUM,y
  beq @end
  phx
  jsr LineChar
  plx
  iny
  dex
  bne @char
  bra @show
@end:
  lda T2
  bne @show
  inc T2
  lda STATE
  cmp #ST_EDIT
  bne @show
  lda #'_'
  jsr LineChar
@show:
  sty NUM_I
  lda NUM_ROW
  jsr LineShow
  inc NUM_ROW
  lda NUM_ROW
  cmp NUM_END
  bne @row
  rts

; EnterEdit - the title: typing the number to call.
EnterEdit:
  lda #ST_EDIT
  sta STATE
  ldx #NUM_SIZE - 1
@keep:
  lda DIAL_NUM,x
  sta NUM_OLD,x
  dex
  bpl @keep
  rts

; EditFrame - keys type and Backspace rubs out. Enter or fire keeps the number,
; saved with the high scores if it changed; Escape or B puts it back.
EditFrame:
  lda EV_FIRE
  bne @keep
  lda EV_SWAP
  bne @undo
@key:
  jsr BufferSize
  cmp #0
  beq @done
  jsr ReadBuffer
  cmp #$0D
  beq @keep
  cmp #$1B
  beq @undo
  cmp #$08
  beq @rubOut
  cmp #$7F
  beq @rubOut
  cmp #'a'
  bcc @letter
  cmp #'z' + 1
  bcs @letter
  and #$DF                         ; capitals, as everything is shown
@letter:
  cmp #' '
  bcc @key
  cmp #$7F
  bcs @key
  pha
  jsr NumberLength
  pla
  cpx #NUM_SIZE - 1
  bcs @key                         ; full
  sta DIAL_NUM,x
  stz DIAL_NUM+1,x
  bra @typed
@rubOut:
  jsr NumberLength
  txa
  beq @key
  stz DIAL_NUM-1,x
@typed:
  jsr DrawNumberTip
  bra @key
@done:
  rts
@undo:
  ldx #NUM_SIZE - 1
@restore:
  lda NUM_OLD,x
  sta DIAL_NUM,x
  dex
  bpl @restore
  bra @back
@keep:
  jsr DefaultNumber
  ldx #NUM_SIZE - 1
@same:
  lda DIAL_NUM,x
  cmp NUM_OLD,x
  bne @save
  dex
  bpl @same
  bra @back
@save:
  jsr SaveScores
@back:
  lda #ST_TITLE
  sta STATE
  jsr SndPick
  jmp DrawSeats
